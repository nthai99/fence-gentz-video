import "server-only";
import "./blob-env";
import { del, list, put } from "@vercel/blob";
import { buildCaption } from "./caption";
import { isBlobUrl, mediaBase } from "./validate";

// One record per video, stored in Vercel Blob as history/<jobId>/record-<random>.json.
// Every save writes a new random-suffixed blob (so the Blob CDN never serves a
// stale copy) and deletes the older ones for that job; the newest one wins.
// HISTORY_PREFIX keeps a second copy of the app (e.g. the Mac + R2 test) in its own Library.
const ROOT = `${(process.env.HISTORY_PREFIX || "history").replace(/\/+$/, "")}/`;
const STALE_MS = 45 * 60 * 1000; // a job with no result after this is reported as failed

export type HistoryItem = {
  jobId: string;
  createdAt: string;
  status: "processing" | "done" | "failed";
  title?: string;
  caption?: string; // caption + hashtags, as shown to the user (editable)
  videoUrl?: string;
  error?: string;
  idea?: string;
  clipUrls?: string[];
  ideaAudioUrl?: string | null;
  posted: boolean;
  postedAt?: string | null;
  updatedAt: string;
};

type Row = { url: string; pathname: string; uploadedAt: Date };

async function listAll(prefix: string): Promise<Row[]> {
  const out: Row[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    out.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

const jobOf = (pathname: string) => pathname.slice(ROOT.length).split("/")[0];

function newestPerJob(rows: Row[]): Map<string, Row> {
  const m = new Map<string, Row>();
  for (const r of rows) {
    const id = jobOf(r.pathname);
    const cur = m.get(id);
    if (!cur || new Date(r.uploadedAt) > new Date(cur.uploadedAt)) m.set(id, r);
  }
  return m;
}

async function readRow(row: Row): Promise<HistoryItem | null> {
  try {
    const res = await fetch(row.url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return (await res.json()) as HistoryItem;
  } catch {
    return null;
  }
}

export async function saveItem(item: HistoryItem): Promise<HistoryItem> {
  const rec = { ...item, updatedAt: new Date().toISOString() };
  const blob = await put(`${ROOT}${item.jobId}/record.json`, JSON.stringify(rec), {
    access: "public",
    addRandomSuffix: true,
    contentType: "application/json",
  });
  try {
    const old = (await listAll(`${ROOT}${item.jobId}/`)).filter((b) => b.url !== blob.url).map((b) => b.url);
    if (old.length) await del(old);
  } catch (err) {
    console.error("history cleanup failed", err);
  }
  return rec;
}

export async function getItem(jobId: string): Promise<HistoryItem | null> {
  const rows = await listAll(`${ROOT}${jobId}/`);
  const row = newestPerJob(rows).get(jobId);
  return row ? readRow(row) : null;
}

type RemoteStatus = {
  status?: string;
  title?: string;
  caption?: string;
  hashtags?: string[] | string;
  video_url?: string;
  error?: string;
};

async function fetchStatus(jobId: string): Promise<RemoteStatus | null> {
  try {
    const res = await fetch(`${mediaBase()}/${jobId}/status.json?t=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as RemoteStatus;
  } catch {
    return null;
  }
}

/** Fill in the result of a job that was still processing. Returns null if nothing changed. */
function applyStatus(item: HistoryItem, s: RemoteStatus | null): HistoryItem | null {
  if (s?.status === "done") {
    return {
      ...item,
      status: "done",
      title: s.title || item.title,
      caption: item.caption || buildCaption(s),
      videoUrl: s.video_url || `${mediaBase()}/${item.jobId}/final.mp4`,
      error: undefined,
    };
  }
  if (s?.status === "failed") {
    return { ...item, status: "failed", error: s.error || "The video could not be made." };
  }
  if (Date.now() - new Date(item.createdAt).getTime() > STALE_MS) {
    return { ...item, status: "failed", error: "The video server never finished this one." };
  }
  return null;
}

async function refresh(item: HistoryItem): Promise<HistoryItem> {
  if (item.status !== "processing") return item;
  const next = applyStatus(item, await fetchStatus(item.jobId));
  if (!next) return item;
  try {
    return await saveItem(next);
  } catch (err) {
    console.error("history refresh save failed", err);
    return next;
  }
}

export async function listItems(): Promise<HistoryItem[]> {
  const rows = newestPerJob(await listAll(ROOT));
  const items = await Promise.all([...rows.values()].map(readRow));
  const fresh = await Promise.all(items.filter((x): x is HistoryItem => !!x).map(refresh));
  return fresh.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Make sure a job has a record (used for jobs started before the library existed). */
export async function ensureItem(jobId: string, startedAt?: number): Promise<HistoryItem> {
  const existing = await getItem(jobId);
  if (existing) return refresh(existing);
  const created =
    startedAt && startedAt > Date.UTC(2026, 0, 1) && startedAt <= Date.now()
      ? new Date(startedAt).toISOString()
      : new Date().toISOString();
  const base: HistoryItem = {
    jobId,
    createdAt: created,
    status: "processing",
    posted: false,
    updatedAt: created,
  };
  const s = await fetchStatus(jobId);
  return saveItem(applyStatus(base, s) ?? base);
}

export async function patchItem(
  jobId: string,
  patch: { posted?: boolean; caption?: string },
): Promise<HistoryItem | null> {
  const item = await getItem(jobId);
  if (!item) return null;
  const next = { ...item };
  if (typeof patch.posted === "boolean") {
    next.posted = patch.posted;
    next.postedAt = patch.posted ? new Date().toISOString() : null;
  }
  if (typeof patch.caption === "string") next.caption = patch.caption.slice(0, 5000);
  return saveItem(next);
}

/** Removes the record and the uploaded clips (the route deletes the video-server copy first). */
export async function deleteItem(jobId: string): Promise<boolean> {
  const rows = await listAll(`${ROOT}${jobId}/`);
  if (!rows.length) return false;
  const item = await readRow(newestPerJob(rows).get(jobId)!);
  const urls = [
    ...rows.map((r) => r.url),
    ...(item?.clipUrls ?? []).filter(isBlobUrl),
    ...(item?.ideaAudioUrl && isBlobUrl(item.ideaAudioUrl) ? [item.ideaAudioUrl] : []),
  ];
  await del(urls);
  return true;
}
