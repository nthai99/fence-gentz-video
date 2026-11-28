import { NextResponse } from "next/server";
import { UUID_RE, mediaBase } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }

  let res: Response;
  try {
    // Cache-buster in case a CDN sits in front of the media host.
    res = await fetch(`${mediaBase()}/${id}/status.json?t=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return NextResponse.json({ error: "Status host unreachable" }, { status: 502, headers: NO_STORE });
  }

  if (res.status === 404 || res.status === 403) {
    return NextResponse.json({ status: "queued" }, { headers: NO_STORE });
  }
  if (!res.ok) {
    return NextResponse.json(
      { error: `Status host returned ${res.status}` },
      { status: 502, headers: NO_STORE },
    );
  }

  try {
    const data = await res.json();
    return NextResponse.json(data, { headers: NO_STORE });
  } catch {
    // Partially written file; treat as still processing.
    return NextResponse.json({ status: "processing" }, { headers: NO_STORE });
  }
}
