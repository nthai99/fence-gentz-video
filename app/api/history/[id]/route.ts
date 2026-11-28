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

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  try {
    const ok = await deleteItem(id);
    if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("history delete failed", err);
    return NextResponse.json({ error: "Couldn't delete." }, { status: 500 });
  }
}
