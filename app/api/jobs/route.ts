import { NextResponse } from "next/server";
import { isBlobUrl } from "@/lib/validate";
import { businessToPrompt } from "@/lib/business";
import { loadBusiness } from "@/lib/business-store";
import { saveItem } from "@/lib/history-store";

export const runtime = "nodejs";

const MAX_CLIPS = 10;
const MAX_IDEA_CHARS = 4000;

export async function POST(req: Request) {
  const webhook = process.env.N8N_WEBHOOK_URL;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!webhook || !secret) {
    return NextResponse.json({ error: "Server is not configured (n8n)" }, { status: 500 });
  }

  let body: { clipUrls?: unknown; idea?: unknown; ideaAudioUrl?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { clipUrls, idea, ideaAudioUrl } = body;
  if (
    !Array.isArray(clipUrls) ||
    clipUrls.length < 1 ||
    clipUrls.length > MAX_CLIPS ||
    !clipUrls.every(isBlobUrl)
  ) {
    return NextResponse.json(
      { error: `clipUrls must be 1-${MAX_CLIPS} Vercel Blob URLs` },
      { status: 400 },
    );
  }
  if (idea !== undefined && idea !== null && typeof idea !== "string") {
    return NextResponse.json({ error: "idea must be a string" }, { status: 400 });
  }
  if (ideaAudioUrl !== undefined && ideaAudioUrl !== null && !isBlobUrl(ideaAudioUrl)) {
    return NextResponse.json({ error: "ideaAudioUrl must be a Vercel Blob URL" }, { status: 400 });
  }

  const jobId = crypto.randomUUID();
  // Business info from the settings page (falls back to the built-in defaults).
  const { profile } = await loadBusiness();
  const payload = {
    job_id: jobId,
    clip_urls: clipUrls,
    idea: typeof idea === "string" ? idea.trim().slice(0, MAX_IDEA_CHARS) : "",
    idea_audio_url: typeof ideaAudioUrl === "string" ? ideaAudioUrl : null,
    business: profile,
    business_prompt: businessToPrompt(profile),
  };

  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tool-secret": secret },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error("n8n webhook failed", res.status, text.slice(0, 500));
      return NextResponse.json(
        { error: `Video service rejected the job (HTTP ${res.status})` },
        { status: 502 },
      );
    }
  } catch (err) {
    console.error("n8n webhook error", err);
    return NextResponse.json({ error: "Could not reach the video service" }, { status: 502 });
  }

  // Add it to the library right away (best effort; the job runs either way).
  try {
    const now = new Date().toISOString();
    await saveItem({
      jobId,
      createdAt: now,
      updatedAt: now,
      status: "processing",
      idea: payload.idea,
      clipUrls: clipUrls as string[],
      ideaAudioUrl: payload.idea_audio_url,
      posted: false,
    });
  } catch (err) {
    console.error("history create failed", err);
  }

  return NextResponse.json({ jobId });
}
