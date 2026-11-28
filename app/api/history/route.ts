import { NextResponse } from "next/server";
import { ensureItem, listItems } from "@/lib/history-store";
import { UUID_RE } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function GET() {
  try {
    return NextResponse.json({ items: await listItems() }, { headers: NO_STORE });
  } catch (err) {
    console.error("history list failed", err);
    return NextResponse.json({ error: "Couldn't load the library." }, { status: 500, headers: NO_STORE });
  }
}

// Adds a job to the library if it isn't there yet (e.g. jobs from before the library existed).
export async function POST(req: Request) {
  let body: { jobId?: unknown; startedAt?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (typeof body.jobId !== "string" || !UUID_RE.test(body.jobId)) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }
  try {
    const item = await ensureItem(body.jobId, typeof body.startedAt === "number" ? body.startedAt : undefined);
    return NextResponse.json({ item }, { headers: NO_STORE });
  } catch (err) {
    console.error("history ensure failed", err);
    return NextResponse.json({ error: "Couldn't save to the library." }, { status: 500 });
  }
}
