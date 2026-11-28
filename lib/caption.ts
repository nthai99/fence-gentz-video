export type CaptionSource = { caption?: string; hashtags?: string[] | string };

/** Caption text plus one line of hashtags, ready to paste into a post. */
export function buildCaption(s: CaptionSource): string {
  const tags = Array.isArray(s.hashtags)
    ? s.hashtags
    : typeof s.hashtags === "string"
      ? s.hashtags.split(/[\s,]+/)
      : [];
  const tagLine = tags
    .map((t) => String(t).trim())
    .filter(Boolean)
    .map((t) => (t.startsWith("#") ? t : `#${t}`))
    .join(" ");
  return [s.caption?.trim(), tagLine].filter(Boolean).join("\n\n");
}
