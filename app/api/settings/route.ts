import { NextResponse } from "next/server";
import { DEFAULT_BUSINESS } from "@/lib/business";
import { loadBusiness, saveBusiness } from "@/lib/business-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function GET() {
  const data = await loadBusiness();
  return NextResponse.json({ ...data, defaults: DEFAULT_BUSINESS }, { headers: NO_STORE });
}

export async function PUT(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  try {
    const saved = await saveBusiness((body as { profile?: unknown })?.profile ?? body);
    return NextResponse.json(saved, { headers: NO_STORE });
  } catch (err) {
    console.error("saveBusiness failed", err);
    return NextResponse.json(
      { error: "Couldn't save settings. Check that a Vercel Blob store is connected." },
      { status: 500 },
    );
  }
}
