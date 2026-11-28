import "server-only";
import "./blob-env";
import { del, list, put } from "@vercel/blob";
import { DEFAULT_BUSINESS, sanitizeBusiness, type BusinessProfile } from "./business";

// Each save is a new blob (random suffix), so the Blob CDN can never serve a
// stale copy. The newest one wins; older versions are deleted after a save.
const PREFIX = "settings/business-profile";

export type StoredBusiness = {
  profile: BusinessProfile;
  source: "saved" | "default";
  updatedAt: string | null;
  warning?: string;
};

export async function loadBusiness(): Promise<StoredBusiness> {
  try {
    const { blobs } = await list({ prefix: PREFIX, limit: 100 });
    if (!blobs.length) return { profile: DEFAULT_BUSINESS, source: "default", updatedAt: null };
    const newest = blobs.reduce((a, b) => (new Date(b.uploadedAt) > new Date(a.uploadedAt) ? b : a));
    const res = await fetch(newest.url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return {
      profile: sanitizeBusiness(await res.json()),
      source: "saved",
      updatedAt: new Date(newest.uploadedAt).toISOString(),
    };
  } catch (err) {
    console.error("loadBusiness failed, using defaults", err);
    return {
      profile: DEFAULT_BUSINESS,
      source: "default",
      updatedAt: null,
      warning: "Couldn't read saved settings from storage, showing defaults.",
    };
  }
}

export async function saveBusiness(input: unknown): Promise<StoredBusiness> {
  const profile = sanitizeBusiness(input);
  const blob = await put(`${PREFIX}.json`, JSON.stringify(profile, null, 2), {
    access: "public",
    addRandomSuffix: true,
    contentType: "application/json",
  });
  // Best-effort cleanup of older versions.
  try {
    const { blobs } = await list({ prefix: PREFIX, limit: 100 });
    const old = blobs.filter((b) => b.url !== blob.url).map((b) => b.url);
    if (old.length) await del(old);
  } catch (err) {
    console.error("old settings cleanup failed", err);
  }
  return { profile, source: "saved", updatedAt: new Date().toISOString() };
}
