import { NextResponse } from "next/server";
import { UUID_RE, mediaBase } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function todayInHouston(): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${mediaBase()}/${id}/final.mp4`, { cache: "no-store" });
  } catch {
    return NextResponse.json({ error: "Media host unreachable" }, { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { error: upstream.status === 404 ? "Video not ready" : `Media host returned ${upstream.status}` },
      { status: upstream.status === 404 ? 404 : 502 },
    );
  }

  // Library downloads pass the day the video was made (?date=YYYY-MM-DD).
  const asked = new URL(req.url).searchParams.get("date") || "";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : todayInHouston();
  const headers = new Headers({
    "content-type": "video/mp4",
    "content-disposition": `attachment; filename="fence-gentz-${day}-${id.slice(0, 4)}.mp4"`,
    "cache-control": "no-store",
  });
  const len = upstream.headers.get("content-length");
  if (len) headers.set("content-length", len);

  return new Response(upstream.body, { status: 200, headers });
}
