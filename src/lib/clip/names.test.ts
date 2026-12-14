import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileName, uniqueFileNames } from "./names.ts";
import type { ClipMedia, Variant } from "./types.ts";

function clip(partial: Partial<Variant> & { id: string }): Variant {
  return {
    kind: "video",
    label: partial.id,
    url: "https://example.com/v.mp4",
    ext: "mp4",
    ...partial,
  };
}

const media: ClipMedia = {
  platform: "x",
  sourceUrl: "https://x.com/SpaceX/status/1",
  title: "Launch",
  author: "SpaceX",
  authorHandle: "SpaceX",
  variants: [],
};

describe("fileName", () => {
  it("numbers a video only when it has an index", () => {
    assert.equal(fileName(media, clip({ id: "a" })), "SpaceX-Launch.mp4");
    assert.equal(fileName(media, clip({ id: "b", index: 2 })), "SpaceX-Launch-02.mp4");
  });
});

describe("uniqueFileNames", () => {
  it("numbers clips that would otherwise save on top of each other", () => {
    assert.deepEqual(uniqueFileNames(media, [clip({ id: "a" }), clip({ id: "b" })]), [
      "SpaceX-Launch-01.mp4",
      "SpaceX-Launch-02.mp4",
    ]);
  });

  it("leaves names alone when they already differ", () => {
    assert.deepEqual(
      uniqueFileNames(media, [clip({ id: "a", index: 1 }), clip({ id: "b", index: 2 })]),
      ["SpaceX-Launch-01.mp4", "SpaceX-Launch-02.mp4"],
    );
  });
});
