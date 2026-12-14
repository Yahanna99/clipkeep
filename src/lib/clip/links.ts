import type { Platform } from "./types";

const TIKTOK = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "www.vm.tiktok.com",
  "www.vt.tiktok.com",
]);

// Kept only so Instagram links can be rejected with a clear message —
// Instagram is not a supported platform and is never resolved.
const INSTAGRAM = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
  "www.instagr.am",
]);

const REDDIT = new Set([
  "reddit.com",
  "www.reddit.com",
  "old.reddit.com",
  "m.reddit.com",
  "np.reddit.com",
  "redd.it",
  "www.redd.it",
  "v.redd.it",
]);

const XHOSTS = new Set([
  "x.com",
  "www.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "vxtwitter.com",
  "fxtwitter.com",
  "fixupx.com",
  "t.co",
]);

const BARE =
  /^(www\.)?(tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|x\.com|twitter\.com|pic\.x\.com|pic\.twitter\.com|t\.co)\b/i;

const EMBEDDED =
  /(?:^|[\s<(])((?:www\.)?(?:(?:vm|vt)\.)?tiktok\.com\/[^\s<>"']+|x\.com\/[^\s<>"']+|twitter\.com\/[^\s<>"']+|pic\.x\.com\/[^\s<>"']+|pic\.twitter\.com\/[^\s<>"']+|t\.co\/[^\s<>"']+)/gi;

/** Hosts X uses for a short link that still has to be opened to find the post. */
const XSHORT = new Set(["t.co", "pic.x.com", "pic.twitter.com"]);

export function ensureHttp(raw: string): string {
  let value = raw.trim().replace(/[\u200B-\u200D\uFEFF]/g, "");
  if (!value) return value;
  if (!/^https?:\/\//i.test(value) && BARE.test(value)) value = `https://${value}`;
  return value;
}

function hostOf(url: URL): string {
  return url.hostname.toLowerCase();
}

export function isRedditHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return REDDIT.has(host) || host.endsWith(".reddit.com") || host.endsWith(".redd.it");
}

export function isXShortHost(hostname: string): boolean {
  return XSHORT.has(hostname.toLowerCase().replace(/^www\./, ""));
}

function unescapeShortTarget(value: string): string {
  return value.replace(/\\\//g, "/").replace(/&amp;/gi, "&").trim();
}

/**
 * Destination buried in the HTML page X now returns for a short link when the
 * request looks like a browser (no Location header, just a refresh / replace).
 */
export function xShortTarget(html: string): string | null {
  const patterns = [
    /http-equiv=["']refresh["'][^>]*\bURL=([^"'>\s]+)/i,
    /location\.replace\(\s*["']([^"']+)["']\s*\)/i,
    /<title>\s*(https?:\/\/[^<\s]+)\s*<\/title>/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (!match?.[1]) continue;
    const target = unescapeShortTarget(match[1]);
    if (/^https?:\/\//i.test(target)) return target;
  }
  return null;
}

export function platformOf(raw: string): Platform | null {
  let url: URL;
  try {
    url = new URL(ensureHttp(raw));
  } catch {
    return null;
  }
  const host = hostOf(url);
  if (TIKTOK.has(host) || host.endsWith(".tiktok.com")) return "tiktok";
  if (XHOSTS.has(host) || host.endsWith(".twitter.com") || host.endsWith(".x.com")) return "x";
  return null;
}

export function isInstagramLink(raw: string): boolean {
  if (/(?:^|[^A-Za-z0-9.-])((?:www\.|m\.)?instagram\.com\/|instagr\.am\/)/i.test(raw)) return true;
  try {
    const host = new URL(ensureHttp(raw)).hostname.toLowerCase();
    return INSTAGRAM.has(host) || host.endsWith(".instagram.com");
  } catch {
    return false;
  }
}

function tiktokConcrete(raw: string): boolean {
  try {
    const url = new URL(ensureHttp(raw));
    const path = url.pathname;
    if (/\/(?:video|photo|v)\/\d{5,}/i.test(path)) return true;
    if (/^\/@[^/]+\/story(?:\/\d{5,})?\/?$/i.test(path)) return true;
    const share = path.match(/^\/t\/([A-Za-z0-9]+)/i);
    if (share && share[1].length >= 5) return true;
    const host = url.hostname.toLowerCase();
    if (
      (host.includes("vm.tiktok") || host.includes("vt.tiktok")) &&
      path.replace(/\//g, "").length >= 5
    ) {
      return true;
    }
    return path.startsWith("/share/") && path.length > 8;
  } catch {
    return false;
  }
}

export function isConcretePost(raw: string): boolean {
  const platform = platformOf(raw);
  if (platform === "tiktok") return tiktokConcrete(raw);
  if (platform === "x") {
    try {
      const url = new URL(ensureHttp(raw));
      if (/\/status\/\d+/.test(url.pathname)) return true;
      return isXShortHost(url.hostname) && url.pathname.length > 2;
    } catch {
      return false;
    }
  }
  return false;
}

function trimTail(value: string): string {
  return value.replace(/[.,;:!?)\]>]+$/g, "");
}

export function extractPostUrl(input: string): string | null {
  const text = input.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, " ").trim();
  if (!text) return null;
  if (!/\s/.test(text)) {
    const single = ensureHttp(text);
    if (platformOf(single)) return single;
  }
  const found: string[] = [];
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) found.push(match[0]);
  for (const match of text.matchAll(EMBEDDED)) {
    if (match[1]) found.push(match[1]);
  }
  for (const item of found) {
    const url = ensureHttp(trimTail(item));
    if (platformOf(url) && isConcretePost(url)) return url;
  }
  for (const item of found) {
    const url = ensureHttp(trimTail(item));
    if (platformOf(url)) return url;
  }
  return null;
}

export function slug(value: string, fallback: string): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/[^\w\s.-]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 42);
  return cleaned || fallback;
}
