export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** True for URLs produced by Vercel Blob (public stores). */
export function isBlobUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

export function mediaBase(): string {
  const base = process.env.MEDIA_BASE_URL;
  if (!base) throw new Error("MEDIA_BASE_URL is not set");
  return base.replace(/\/+$/, "");
}
