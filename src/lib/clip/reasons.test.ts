import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  incompleteLinkMessage,
  tiktokFailureMessage,
  tiktokPageStatus,
  xFailureMessage,
} from "./reasons.ts";

const PAGE = (detail: unknown) =>
  `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({
    __DEFAULT_SCOPE__: { "webapp.video-detail": detail },
  })}</script></html>`;

describe("tiktokPageStatus", () => {
  it("reads TikTok's own status code and message", () => {
    assert.deepEqual(
      tiktokPageStatus(PAGE({ statusCode: 10204, statusMsg: "status_self_see" })),
      { statusCode: 10204, statusMsg: "status_self_see", privateItem: null },
    );
  });

  it("reads a private flag from the item when TikTok includes one", () => {
    assert.deepEqual(
      tiktokPageStatus(
        PAGE({
          statusCode: 0,
          statusMsg: "",
          itemInfo: { itemStruct: { privateItem: true } },
        }),
      ),
      { statusCode: 0, statusMsg: "", privateItem: true },
    );
  });
});

describe("tiktokFailureMessage", () => {
  it("uses TikTok's self-see status instead of a generic public-post guess", () => {
    assert.equal(
      tiktokFailureMessage(
        { statusCode: 10204, statusMsg: "status_self_see", privateItem: null },
        "Url parsing is failed! Please check url.",
      ),
      "TikTok says this post is only visible to its owner (status_self_see).",
    );
  });

  it("uses TikTok's missing-item status", () => {
    assert.equal(
      tiktokFailureMessage(
        { statusCode: 10204, statusMsg: "item doesn't exist", privateItem: null },
        "Url parsing is failed! Please check url.",
      ),
      "TikTok says this item doesn't exist.",
    );
  });

  it("falls back to the resolver message when the page has no status", () => {
    assert.equal(
      tiktokFailureMessage(null, "Url parsing is failed! Please check url."),
      "TikTok's resolver said: Url parsing is failed! Please check url.",
    );
  });
});

describe("xFailureMessage", () => {
  it("reports PRIVATE_TWEET for a private post", () => {
    assert.equal(
      xFailureMessage({ httpStatus: 401, apiCode: 401, apiMessage: "PRIVATE_TWEET" }),
      "X returned PRIVATE_TWEET. This post is private.",
    );
  });

  it("reports NOT_FOUND without guessing deleted or private", () => {
    assert.equal(
      xFailureMessage({ httpStatus: 404, apiCode: 404, apiMessage: "NOT_FOUND" }),
      "X returned NOT_FOUND for that post.",
    );
  });

  it("keeps the age-restricted reason when the public page shows that gate", () => {
    assert.match(
      xFailureMessage({ httpStatus: 404, apiCode: 404, apiMessage: "NOT_FOUND", ageRestricted: true }),
      /age-restricted/,
    );
  });
});

describe("incompleteLinkMessage", () => {
  it("names a TikTok profile link instead of asking for a TikTok link", () => {
    assert.equal(
      incompleteLinkMessage("tiktok", "www.tiktok.com"),
      "That TikTok link is not a video or photo post.",
    );
  });
});
