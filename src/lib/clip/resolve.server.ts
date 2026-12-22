import { ByteLru } from "./cache";
import { egressFetch } from "./egress.server";
import {
  ensureHttp,
  extractPostUrl,
  isInstagramLink,
  isRedditHost,
  isXShortHost,
  mediaFocus,
  platformOf,
  xAgeRestricted,
  xShortTarget,
} from "./links";
import { tiktokFailureMessage, tiktokPageStatus, xFailureMessage } from "./reasons";
import { numberExtraVideos } from "./targets";
import type { ClipMedia, Variant } from "./types";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

class ClipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClipError";
  }
}

const RESOLVE_TTL_MS = 4 * 60 * 1000;
/** Bounded so a flood of distinct posts can't grow this map without limit. */
const resolveCache = new ByteLru<ClipMedia>({
  maxEntries: 200,
  maxBytes: Number.MAX_SAFE_INTEGER,
  ttlMs: RESOLVE_TTL_MS,
});

async function readText(url: string, headers: HeadersInit, timeoutMs = 20000): Promise<Response> {
  return egressFetch(url, { headers, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function qualityLabel(width?: number, height?: number): string {
  const shortSide = Math.min(width || 0, height || 0);
  const buckets = [2160, 1440, 1080, 720, 540, 480, 360];
  const bucket = buckets.find((size) => shortSide >= size - 80);
  if (bucket) return `${bucket}p`;
  if (shortSide) return `${shortSide}p`;
  return "Video";
}

async function resolveTikTok(raw: string): Promise<ClipMedia> {
  const sourceUrl = ensureHttp(raw);
  let data: Record<string, unknown> | null = null;
  let resolverMsg = "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 1100));
    const response = await readText(
      `https://www.tikwm.com/api/?hd=1&url=${encodeURIComponent(sourceUrl)}`,
      {
        "User-Agent": UA,
        Accept: "application/json",
      },
    );
    const json = asRecord(await response.json().catch(() => null));
    const next = asRecord(json?.data);
    if (response.ok && next && json?.code === 0) {
      data = next;
      break;
    }
    resolverMsg = str(json?.msg) || resolverMsg;
    if (!/limit|too many|rate/i.test(resolverMsg)) break;
  }
  if (!data) {
    throw new ClipError(await tiktokMissReason(sourceUrl, resolverMsg));
  }
  const author = asRecord(data.author);
  const handle = str(author?.unique_id);
  const name = str(author?.nickname) || handle || "TikTok";
  const title = str(data.title) || "TikTok";
  const images = Array.isArray(data.images)
    ? data.images.filter((item): item is string => typeof item === "string")
    : [];
  // Live Photo motion videos ride alongside the stills in `live_images`
  // (same order, one per slide). Without these, Live Photos save as plain photos.
  const liveImages = Array.isArray(data.live_images)
    ? data.live_images.filter((item): item is string => typeof item === "string")
    : [];
  const variants: Variant[] = [];
  if (images.length) {
    images.forEach((url, index) => {
      variants.push({
        id: `photo-${index + 1}`,
        kind: "image",
        label: images.length > 1 ? `Photo ${index + 1}` : "Photo",
        url,
        ext: "jpg",
        index: index + 1,
        noWatermark: true,
      });
      const motion = liveImages[index];
      if (motion) {
        variants.push({
          id: `live-video-${index + 1}`,
          kind: "video",
          label: images.length > 1 ? `Live video ${index + 1}` : "Live video",
          url: motion,
          ext: "mp4",
          index: index + 1,
          noWatermark: true,
        });
      }
    });
  } else {
    const hd = str(data.hdplay);
    const play = str(data.play);
    if (hd) {
      variants.push({
        id: "video-hd",
        kind: "video",
        label: "HD · no watermark",
        url: hd,
        ext: "mp4",
        noWatermark: true,
        group: str(data.id) || "video",
      });
    }
    if (play && play !== hd) {
      variants.push({
        id: "video-sd",
        kind: "video",
        label: "Video · no watermark",
        url: play,
        ext: "mp4",
        noWatermark: true,
        group: str(data.id) || "video",
      });
    }
    const music = str(data.music);
    if (music) {
      variants.push({
        id: "audio",
        kind: "audio",
        label: "Audio",
        url: music,
        ext: "mp3",
      });
    }
  }
  if (!variants.length) {
    throw new ClipError("TikTok didn’t include a photo or video on that post.");
  }
  return {
    platform: "tiktok",
    sourceUrl,
    title,
    author: name,
    authorHandle: handle,
    thumbnail: str(data.origin_cover) || str(data.cover),
    duration: images.length ? undefined : num(data.duration),
    variants,
  };
}

function xStatusId(raw: string): string | null {
  try {
    return new URL(ensureHttp(raw)).pathname.match(/\/status\/(\d+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function httpUrl(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Read only the start of a short-link page — the destination is in the first few hundred bytes. */
async function readHead(response: Response, max = 8192): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(Math.min(size, max));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.byteLength, bytes.byteLength - offset);
    if (take <= 0) break;
    bytes.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return new TextDecoder().decode(bytes.subarray(0, offset));
}

/**
 * t.co and pic.x.com are the links X actually hands out. A browser user agent
 * gets a 200 HTML refresh instead of a Location header, so follow with a plain
 * client and, if that still comes back as a page, read the refresh target.
 */
async function expandXShort(raw: string): Promise<string> {
  let current = ensureHttp(raw);
  for (let hop = 0; hop < 4; hop += 1) {
    let host = "";
    try {
      const url = new URL(current);
      if (url.protocol !== "http:" && url.protocol !== "https:") break;
      host = url.hostname;
    } catch {
      break;
    }
    if (!isXShortHost(host)) return current;
    const response = await fetch(current, {
      redirect: "manual",
      headers: {
        "User-Agent": "ClipkeepLink/1.0",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(12000),
    });
    const location = response.headers.get("location");
    if (location) {
      await response.body?.cancel().catch(() => undefined);
      const next = httpUrl(location, current);
      if (!next) throw new ClipError("That short X link didn’t open. Paste the post link instead.");
      current = next;
      continue;
    }
    const target = xShortTarget(await readHead(response));
    if (!target) throw new ClipError("That short X link didn’t open. Paste the post link instead.");
    const next = httpUrl(target, current);
    if (!next) throw new ClipError("That short X link didn’t open. Paste the post link instead.");
    current = next;
  }
  return current;
}

async function tiktokMissReason(sourceUrl: string, resolverMsg: string): Promise<string> {
  try {
    const response = await fetch(sourceUrl, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });
    const html = await readHead(response, 500_000);
    return tiktokFailureMessage(tiktokPageStatus(html), resolverMsg);
  } catch {
    return tiktokFailureMessage(null, resolverMsg);
  }
}

/**
 * fxtwitter says "not found" both for a missing post and for a public post X
 * has age-restricted. The public page names the age gate when that is the case.
 */
async function xMissReason(
  id: string,
  httpStatus: number,
  apiCode?: number,
  apiMessage?: string,
): Promise<string> {
  let ageRestricted = false;
  if (httpStatus === 404 || apiCode === 404 || /^NOT_FOUND$/i.test(apiMessage || "")) {
    try {
      const response = await fetch(`https://x.com/i/status/${id}`, {
        headers: { "User-Agent": UA, Accept: "text/html" },
        redirect: "follow",
        signal: AbortSignal.timeout(12000),
      });
      const html = await readHead(response, 400_000);
      ageRestricted = xAgeRestricted(html);
    } catch {
      ageRestricted = false;
    }
  }
  return xFailureMessage({ httpStatus, apiCode, apiMessage, ageRestricted });
}

async function resolveX(raw: string): Promise<ClipMedia> {
  const source = await expandXShort(raw);
  const id = xStatusId(source);
  if (!id) throw new ClipError("Paste the X post link — the one with /status/ in it.");
  const response = await readText(`https://api.fxtwitter.com/status/${id}`, {
    "User-Agent": UA,
    Accept: "application/json",
  });
  const json = asRecord(await response.json().catch(() => null));
  const tweet = asRecord(json?.tweet);
  if (!response.ok || !tweet) {
    throw new ClipError(
      await xMissReason(id, response.status, num(json?.code), str(json?.message)),
    );
  }
  const author = asRecord(tweet.author);
  const media = asRecord(tweet.media);
  const all = Array.isArray(media?.all) ? media.all : [];
  const variants: Variant[] = [];
  let photoIndex = 0;
  for (const entry of all) {
    const item = asRecord(entry);
    if (!item) continue;
    const url = str(item.url);
    if (!url) continue;
    const type = str(item.type);
    if (type === "photo" || type === "image") {
      if (url.includes(".m3u8")) continue;
      photoIndex += 1;
      variants.push({
        id: `photo-${str(item.id) || photoIndex}`,
        kind: "image",
        label: `Photo ${photoIndex}`,
        url,
        ext: "jpg",
        width: num(item.width),
        height: num(item.height),
        index: photoIndex,
      });
      continue;
    }
    if (type !== "video" && type !== "gif") continue;
    const group = str(item.id) || "video";
    const formats = Array.isArray(item.formats) ? item.formats : [];
    const mp4s = formats
      .map((format) => asRecord(format))
      .filter(
        (format): format is Record<string, unknown> =>
          !!format && str(format.container) === "mp4" && !!str(format.url),
      );
    if (mp4s.length) {
      const ranked = [...mp4s].sort((a, b) => (num(b.bitrate) || 0) - (num(a.bitrate) || 0));
      for (const format of ranked) {
        const formatUrl = str(format.url)!;
        const size = formatUrl.match(/(\d{3,4})x(\d{3,4})/);
        const width = size ? Number(size[1]) : num(item.width);
        const height = size ? Number(size[2]) : num(item.height);
        variants.push({
          id: `video-${group}-${width || 0}-${num(format.bitrate) || 0}`,
          kind: "video",
          label: qualityLabel(width, height),
          url: formatUrl,
          ext: "mp4",
          width,
          height,
          bitrate: num(format.bitrate),
          group,
        });
      }
    } else if (!url.includes(".m3u8")) {
      variants.push({
        id: `video-${group}`,
        kind: "video",
        label: qualityLabel(num(item.width), num(item.height)),
        url,
        ext: "mp4",
        width: num(item.width),
        height: num(item.height),
        group,
      });
    }
  }
  numberExtraVideos(variants);
  if (!variants.length) throw new ClipError("That X post doesn’t have a photo or video to save.");
  const text = str(tweet.text) || "X post";
  let thumbnail: string | undefined;
  for (const entry of all) {
    const item = asRecord(entry);
    const thumb = item ? str(item.thumbnail_url) : undefined;
    if (thumb) {
      thumbnail = thumb;
      break;
    }
  }
  const firstVideo = all
    .map((entry) => asRecord(entry))
    .find((item) => item && str(item.type) === "video");
  return {
    platform: "x",
    sourceUrl: str(tweet.url) || `https://x.com/i/status/${id}`,
    title: text.replace(/\s+/g, " ").trim(),
    author: str(author?.name) || str(author?.screen_name) || "X",
    authorHandle: str(author?.screen_name),
    thumbnail: variants.find((variant) => variant.kind === "image")?.url || thumbnail,
    duration: firstVideo ? num(firstVideo.duration) : undefined,
    variants,
  };
}

export async function resolveClipUrl(
  input: string,
  options?: { fresh?: boolean },
): Promise<ClipMedia> {
  if (isInstagramLink(input)) {
    throw new ClipError("Instagram links aren’t supported. Paste a TikTok or X link.");
  }
  let extracted = extractPostUrl(input);
  if (!extracted) {
    let hostname = "";
    try {
      hostname = new URL(ensureHttp(input.trim())).hostname;
    } catch {
      hostname = "";
    }
    if (hostname && isRedditHost(hostname)) {
      throw new ClipError("Clipkeep doesn’t save Reddit posts. Paste a TikTok or X link.");
    }
    throw new ClipError("Paste a TikTok or X link.");
  }
  // Open t.co / pic.x.com before the cache key, so the status id is what we store.
  if (platformOf(extracted) === "x" && isXShortHost(new URL(ensureHttp(extracted)).hostname)) {
    extracted = await expandXShort(extracted);
  }
  const platform = platformOf(extracted);
  const statusId = platform === "x" ? extracted.match(/\/status\/(\d+)/)?.[1] : null;
  const cacheKey =
    platform === "x" && statusId
      ? `x:${statusId}`
      : platform === "tiktok"
        ? `tt:${extracted.split("?")[0]}`
        : "";
  if (!options?.fresh && cacheKey) {
    const hit = resolveCache.get(cacheKey);
    if (hit) return withFocus(hit, extracted);
  }
  let media: ClipMedia;
  if (platform === "tiktok") media = await resolveTikTok(extracted);
  else if (platform === "x") media = await resolveX(extracted);
  else throw new ClipError("Paste a TikTok or X link.");
  if (cacheKey && !media.notice) resolveCache.set(cacheKey, media);
  return withFocus(media, extracted);
}

function withFocus(media: ClipMedia, url: string): ClipMedia {
  if (media.platform !== "x") return media;
  const focus = mediaFocus(url);
  if (!focus) return media;
  return { ...media, focus };
}
