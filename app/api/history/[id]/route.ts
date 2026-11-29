import { NextResponse } from "next/server";
import { deleteItem, patchItem } from "@/lib/history-store";
import { UUID_RE } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  let body: { posted?: unknown; caption?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const patch: { posted?: boolean; caption?: string } = {};
  if (typeof body.posted === "boolean") patch.posted = body.posted;
  if (typeof body.caption === "string") patch.caption = body.caption;
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  try {
    const item = await patchItem(id, patch);
    if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ item });
  } catch (err) {
    console.error("history patch failed", err);
    return NextResponse.json({ error: "Couldn't save." }, { status: 500 });
  }
}

// Removes the job's folder (final MP4 + status.json) on the video server via the
// n8n "Delete Request" webhook, which lives next to the job webhook at <url>-delete.
async function deleteOnVideoServer(jobId: string): Promise<boolean> {
  const base = process.env.N8N_WEBHOOK_URL;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!base || !secret) return false;
  const url = process.env.N8N_DELETE_WEBHOOK_URL || `${base.replace(/\/+$/, "")}-delete`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tool-secret": secret },
      body: JSON.stringify({ job_id: jobId }),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) console.error("video server delete failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
    return res.ok;
  } catch (err) {
    console.error("video server delete error", err);
    return false;
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  // Server copy first: if that fails the Library entry stays, so it can be retried.
  if (!(await deleteOnVideoServer(id))) {
    return NextResponse.json(
      { error: "Couldn't remove the video from the video server. Try again." },
      { status: 502 },
    );
  }
  try {
    const ok = await deleteItem(id);
    if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("history delete failed", err);
    return NextResponse.json({ error: "Couldn't delete." }, { status: 500 });
  }
}
