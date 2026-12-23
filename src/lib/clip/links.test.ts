import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractPostUrl,
  isConcretePost,
  isInstagramLink,
  mediaFocus,
  platformOf,
  xAgeRestricted,
  xShortTarget,
} from "./links.ts";

const TIKTOK_VIDEO = "https://www.tiktok.com/@someuser/video/1234567890123456789";
const X_POST = "https://x.com/someuser/status/1234567890123";
const INSTAGRAM_POST = "https://www.instagram.com/p/ABCdef123_-/";
const INSTAGRAM_REEL = "https://www.instagram.com/reel/ABCdef123_-/";

describe("platformOf", () => {
  it("detects TikTok links", () => {
    assert.equal(platformOf(TIKTOK_VIDEO), "tiktok");
    assert.equal(platformOf("https://vm.tiktok.com/AbCdEf123/"), "tiktok");
  });

  it("detects X links", () => {
    assert.equal(platformOf(X_POST), "x");
    assert.equal(platformOf("https://twitter.com/someuser/status/1234567890123"), "x");
    assert.equal(platformOf("https://pic.x.com/6HeC0h7d4u"), "x");
    assert.equal(platformOf("https://t.co/6HeC0h7d4u"), "x");
  });

  it("does not treat Instagram links as a supported platform", () => {
    assert.equal(platformOf(INSTAGRAM_POST), null);
    assert.equal(platformOf(INSTAGRAM_REEL), null);
    assert.equal(platformOf("https://www.instagram.com/stories/someuser/123456789/"), null);
  });
});

describe("isInstagramLink", () => {
  it("recognizes Instagram post, reel, and story links", () => {
    assert.equal(isInstagramLink(INSTAGRAM_POST), true);
    assert.equal(isInstagramLink(INSTAGRAM_REEL), true);
    assert.equal(isInstagramLink("https://www.instagram.com/stories/someuser/123456789/"), true);
    assert.equal(isInstagramLink("https://instagr.am/p/ABCdef123_-/"), true);
  });

  it("recognizes an Instagram link inside share text", () => {
    assert.equal(isInstagramLink(`Check this out ${INSTAGRAM_REEL} via Instagram`), true);
  });

  it("does not flag TikTok or X links", () => {
    assert.equal(isInstagramLink(TIKTOK_VIDEO), false);
    assert.equal(isInstagramLink(X_POST), false);
  });
});

describe("extractPostUrl", () => {
  it("extracts TikTok and X links from share text", () => {
    assert.equal(extractPostUrl(`watch this ${TIKTOK_VIDEO} now`), TIKTOK_VIDEO);
    assert.equal(extractPostUrl(`watch this ${X_POST} now`), X_POST);
    assert.equal(
      extractPostUrl("watch this https://pic.x.com/6HeC0h7d4u now"),
      "https://pic.x.com/6HeC0h7d4u",
    );
    assert.equal(extractPostUrl("pic.x.com/6HeC0h7d4u"), "https://pic.x.com/6HeC0h7d4u");
    assert.equal(extractPostUrl(`https://t.co/SqVAoX0Q3L ${X_POST}`), X_POST);
  });

  it("never extracts an Instagram link", () => {
    assert.equal(extractPostUrl(INSTAGRAM_POST), null);
    assert.equal(extractPostUrl(`watch this ${INSTAGRAM_REEL} now`), null);
  });
});

describe("mediaFocus", () => {
  it("reads the photo or video a link points at", () => {
    assert.deepEqual(mediaFocus("https://x.com/someuser/status/1234567890123/video/2"), {
      kind: "video",
      index: 2,
    });
    assert.deepEqual(mediaFocus("https://x.com/someuser/status/1234567890123/photo/3"), {
      kind: "image",
      index: 3,
    });
    assert.equal(mediaFocus(X_POST), null);
  });
});

describe("xAgeRestricted", () => {
  it("recognizes the login wall X puts on an age-restricted post", () => {
    assert.equal(
      xAgeRestricted(
        '{"__typename":"TweetTombstone","tombstone":{"__typename":"BlurredMediaTombstone","text":{"text":"Age-restricted adult content. This content might not be appropriate for people under 18 years old. To view this media, you’ll need to log in to X."}}}',
      ),
      true,
    );
    assert.equal(xAgeRestricted("<html><title>Just a post</title></html>"), false);
  });
});

describe("xShortTarget", () => {
  const PAGE =
    '<head><noscript><META http-equiv="refresh" content="0;URL=https://x.com/ginamilan_/status/2051603925938119039/video/1"></noscript><title>https://x.com/ginamilan_/status/2051603925938119039/video/1</title></head><script>window.opener = null; location.replace("https:\\/\\/x.com\\/ginamilan_\\/status\\/2051603925938119039\\/video\\/1")</script>';

  it("reads the refresh URL from the page X returns to browsers", () => {
    assert.equal(xShortTarget(PAGE), "https://x.com/ginamilan_/status/2051603925938119039/video/1");
  });

  it("reads a location.replace target when there is no refresh tag", () => {
    assert.equal(
      xShortTarget('location.replace("https:\\/\\/x.com\\/someuser\\/status\\/1234567890123")'),
      "https://x.com/someuser/status/1234567890123",
    );
  });

  it("ignores a page that is not a short-link bounce", () => {
    assert.equal(xShortTarget("<html><title>Not a link</title></html>"), null);
    assert.equal(xShortTarget('location.replace("javascript:alert(1)")'), null);
  });
});

describe("isConcretePost", () => {
  it("accepts TikTok videos and X posts", () => {
    assert.equal(isConcretePost(TIKTOK_VIDEO), true);
    assert.equal(isConcretePost("https://www.tiktok.com/@tiktok/video/1"), true);
    assert.equal(isConcretePost(X_POST), true);
    assert.equal(isConcretePost("https://x.com/someuser/status/1234567890123/video/1"), true);
    assert.equal(isConcretePost("https://t.co/6HeC0h7d4u"), true);
    assert.equal(isConcretePost("https://pic.x.com/6HeC0h7d4u"), true);
    assert.equal(isConcretePost("https://pic.twitter.com/6HeC0h7d4u"), true);
  });

  it("rejects an X profile, a TikTok profile, or an empty short link", () => {
    assert.equal(isConcretePost("https://www.tiktok.com/@tiktok"), false);
    assert.equal(isConcretePost("https://x.com/someuser"), false);
    assert.equal(isConcretePost("https://pic.x.com/"), false);
    assert.equal(isConcretePost("https://t.co/"), false);
  });

  it("rejects Instagram links", () => {
    assert.equal(isConcretePost(INSTAGRAM_POST), false);
    assert.equal(isConcretePost(INSTAGRAM_REEL), false);
  });
});
