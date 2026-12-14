export type Platform = "tiktok" | "x";
export type MediaKind = "image" | "video" | "audio";

export type Variant = {
  id: string;
  kind: MediaKind;
  label: string;
  url: string;
  ext: string;
  width?: number;
  height?: number;
  bitrate?: number;
  index?: number;
  group?: string;
  noWatermark?: boolean;
};

export type ClipMedia = {
  platform: Platform;
  sourceUrl: string;
  title: string;
  author: string;
  authorHandle?: string;
  thumbnail?: string;
  duration?: number;
  notice?: string;
  /** Set when the pasted link points at one photo or video inside the post. */
  focus?: { kind: "image" | "video"; index: number };
  variants: Variant[];
};
