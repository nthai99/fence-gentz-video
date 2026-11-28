import "@/lib/blob-env";
import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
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

// Presigned client uploads: the server asks Vercel Blob for a short-lived signed
// token (works with the store's OIDC connection or a BLOB_READ_WRITE_TOKEN), and
// the browser uploads straight to Blob with uploadPresigned().
export async function POST(request: Request) {
  let body: HandleUploadPresignedBody;
  try {
    body = (await request.json()) as HandleUploadPresignedBody;
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  try {
    const json = await handleUploadPresigned({
      body,
      request,
      // Only used to verify upload-completed callbacks, which this app doesn't request.
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY || "unused",
      getSignedToken: async (pathname) => {
        // Token requests come from the browser: they must carry a valid session.
        if (!(await isAuthedRequest(request))) throw new Error("Unauthorized");
        const token = await issueSignedToken({
          pathname,
          operations: ["put"],
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_BYTES,
          validUntil: Date.now() + 60 * 60 * 1000,
        });
        return {
          token,
          urlOptions: {
            allowedContentTypes: ALLOWED_CONTENT_TYPES,
            maximumSizeInBytes: MAX_BYTES,
            addRandomSuffix: true,
          },
        };
      },
    });
    return NextResponse.json(json);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload error";
    if (message !== "Unauthorized") console.error("blob upload token failed", err);
    return NextResponse.json(
      { error: message },
      { status: message === "Unauthorized" ? 401 : 400 },
    );
  }
}
