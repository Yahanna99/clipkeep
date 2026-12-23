/**
 * Failure text built only from what the platform or resolver actually returned.
 * Reasons stay exact; wording stays plain. No raw platform codes, and no guesses.
 */

export type TikTokPageStatus = {
  statusCode: number | null;
  statusMsg: string;
  privateItem: boolean | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function plainResolverText(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/[.]+$/, "");
}

/** Read TikTok's own video-detail status from the public post page. */
export function tiktokPageStatus(html: string): TikTokPageStatus | null {
  const match = html.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)<\/script>/s,
  );
  if (!match?.[1]) return null;
  try {
    const data = asRecord(JSON.parse(match[1]));
    const scope = asRecord(data?.__DEFAULT_SCOPE__);
    const detail = asRecord(scope?.["webapp.video-detail"]);
    if (!detail) return null;
    const item = asRecord(asRecord(detail.itemInfo)?.itemStruct);
    const statusCode = typeof detail.statusCode === "number" ? detail.statusCode : null;
    const statusMsg = typeof detail.statusMsg === "string" ? detail.statusMsg.trim() : "";
    const privateItem = typeof item?.privateItem === "boolean" ? item.privateItem : null;
    return { statusCode, statusMsg, privateItem };
  } catch {
    return null;
  }
}

export function tiktokFailureMessage(
  page: TikTokPageStatus | null,
  resolverMsg: string,
): string {
  if (page?.privateItem === true) {
    return "TikTok says this post is private.";
  }
  if (page && page.statusCode && page.statusCode !== 0) {
    const msg = page.statusMsg;
    if (/status_self_see/i.test(msg)) {
      return "TikTok says this post is only visible to its owner.";
    }
    if (/item doesn't exist/i.test(msg)) {
      return "TikTok says this post doesn't exist.";
    }
    if (/author_status/i.test(msg)) {
      return "TikTok says this post isn't available because of the author's account status.";
    }
    if (page.statusCode === 10216) return "TikTok says this video is private.";
    if (page.statusCode === 10222) return "TikTok says this account is private.";
    if (page.statusCode === 10241) return "TikTok says this video was deleted.";
    if (msg && !/^\d+$/.test(msg) && !/_/.test(msg)) {
      return `TikTok says: ${plainResolverText(msg)}.`;
    }
    return "TikTok says this post isn't available.";
  }
  const resolver = resolverMsg.trim();
  if (/limit|too many|rate/i.test(resolver)) {
    return "TikTok is limiting requests right now. Wait a minute and try again.";
  }
  if (/url parsing is failed/i.test(resolver)) {
    return "TikTok's download service couldn't read that link.";
  }
  if (resolver) return `TikTok's download service said: ${plainResolverText(resolver)}.`;
  return "TikTok did not return media for that post.";
}

export function xFailureMessage(input: {
  httpStatus: number;
  apiCode?: number;
  apiMessage?: string;
  ageRestricted?: boolean;
}): string {
  if (input.ageRestricted) {
    return "This post is public, but X marks it as age-restricted. X only shows that video to a logged-in account, so Clipkeep can't save it.";
  }
  const code = input.apiCode ?? input.httpStatus;
  const message = (input.apiMessage || "").trim();
  if (code === 401 || /^PRIVATE_TWEET$/i.test(message)) {
    return "This X post is private.";
  }
  if (code === 404 || /^NOT_FOUND$/i.test(message)) {
    return "X couldn't find that post.";
  }
  if (code === 403) {
    return "X blocked the request for that post.";
  }
  if (code === 429) {
    return "X is limiting requests right now. Wait a minute and try again.";
  }
  if (code === 500 || /^API_FAIL$/i.test(message)) {
    return "X's download service failed to return that post.";
  }
  if (message && !/^[A-Z0-9_]+$/.test(message)) {
    return `X said: ${plainResolverText(message)}.`;
  }
  if (input.httpStatus) return "X couldn't return that post.";
  return "X did not return that post.";
}

export function incompleteLinkMessage(platform: "tiktok" | "x" | null, host: string): string {
  if (platform === "tiktok") return "That TikTok link is not a video or photo post.";
  if (platform === "x") return "Paste the X post link — the one with /status/ in it.";
  if (host) return "That link is not a TikTok or X post.";
  return "Paste a TikTok or X link.";
}
