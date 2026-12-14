import { slug } from "./links.ts";
import type { ClipMedia, Variant } from "./types";

export function fileName(media: ClipMedia, variant: Variant): string {
  const who = slug(media.authorHandle || media.author, "clipkeep");
  const what = slug(media.title, variant.kind);
  if (variant.kind === "image") {
    return `${who}-${what}-${String(variant.index ?? 1).padStart(2, "0")}.${variant.ext}`;
  }
  // Numbered videos (a Live Photo's motion clips, or a second clip in the
  // post) need distinct names, or they'd overwrite each other.
  if (variant.kind === "video" && variant.index != null) {
    return `${who}-${what}-${String(variant.index).padStart(2, "0")}.${variant.ext}`;
  }
  return `${who}-${what}.${variant.ext}`;
}

/** When one save includes two files that would share a name, number each of them. */
export function uniqueFileNames(media: ClipMedia, variants: readonly Variant[]): string[] {
  const bases = variants.map((variant) => fileName(media, variant));
  const totals = new Map<string, number>();
  for (const name of bases) totals.set(name, (totals.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return bases.map((name) => {
    if ((totals.get(name) ?? 0) < 2) return name;
    const next = (seen.get(name) ?? 0) + 1;
    seen.set(name, next);
    const stamped = String(next).padStart(2, "0");
    return name.replace(/(\.[^.]+)$/, `-${stamped}$1`);
  });
}
