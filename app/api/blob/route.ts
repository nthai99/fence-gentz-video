import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { isAuthedRequest } from "@/lib/session";

export const runtime = "nodejs";

const ALLOWED_CONTENT_TYPES = [
  "video/*", // mp4, quicktime (.mov), webm, m4v, etc.
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
];
const MAX_BYTES = 200 * 1024 * 1024; // 200 MB

export async function POST(request: Request) {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => {
        // Token generation is a browser request: it must carry a valid session.
        if (!(await isAuthedRequest(request))) {
          throw new Error("Unauthorized");
        }
        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: true,
        };
      },
      // No onUploadCompleted: the browser already gets the blob URL from upload(),
      // so the app doesn't need Vercel Blob's server-to-server callback.
    });
    return NextResponse.json(json);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload error";
    return NextResponse.json(
      { error: message },
      { status: message === "Unauthorized" ? 401 : 400 },
    );
  }
}
