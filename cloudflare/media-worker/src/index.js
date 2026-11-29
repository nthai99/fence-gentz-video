// Fence Gentz media: serves videos from the fence-gentz-videos R2 bucket and
// lets the Mac mini's n8n upload/delete them with a shared secret.
//   GET/HEAD /<key>            public (Range supported, for video playback)
//   PUT      /<key>            upload (Authorization: Bearer <UPLOAD_SECRET>)
//   DELETE   /<prefix>/        delete everything under a job folder (same auth)
const KEY_RE = /^fencegentz\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/;
const JOB_RE = /^fencegentz\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/;
const TYPES = { mp4: "video/mp4", json: "application/json", pcm: "application/octet-stream", wav: "audio/wav" };

const cors = { "access-control-allow-origin": "*", "access-control-expose-headers": "content-length, content-range, etag" };
const text = (body, status) => new Response(body, { status, headers: { ...cors, "content-type": "text/plain" } });

function authorized(req, env) {
  const got = req.headers.get("authorization") || "";
  const want = `Bearer ${env.UPLOAD_SECRET || ""}`;
  if (!env.UPLOAD_SECRET || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const key = decodeURIComponent(url.pathname.slice(1));

    if (req.method === "OPTIONS") {
      return new Response(null, { headers: { ...cors, "access-control-allow-methods": "GET, HEAD", "access-control-allow-headers": "range" } });
    }

    if (req.method === "GET" || req.method === "HEAD") {
      if (!KEY_RE.test(key)) return text("Not found", 404);
      const obj = await env.BUCKET.get(key, { range: req.headers, onlyIf: req.headers });
      if (!obj) return text("Not found", 404);
      const headers = new Headers(cors);
      obj.writeHttpMetadata(headers);
      headers.set("etag", obj.httpEtag);
      headers.set("accept-ranges", "bytes");
      headers.set("cache-control", key.endsWith(".json") ? "no-store" : "public, max-age=3600");
      if (!("body" in obj)) return new Response(null, { status: 304, headers });
      let status = 200;
      if (obj.range && req.headers.has("range")) {
        const { offset = 0, length = obj.size - offset } = obj.range;
        headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
        headers.set("content-length", String(length));
        status = 206;
      } else {
        headers.set("content-length", String(obj.size));
      }
      return new Response(req.method === "HEAD" ? null : obj.body, { status, headers });
    }

    if (!authorized(req, env)) return text("Unauthorized", 401);

    if (req.method === "PUT") {
      if (!KEY_RE.test(key)) return text("Bad key", 400);
      const ext = key.split(".").pop();
      await env.BUCKET.put(key, req.body, {
        httpMetadata: { contentType: TYPES[ext] || "application/octet-stream" },
      });
      return Response.json({ ok: true, key }, { headers: cors });
    }

    if (req.method === "DELETE") {
      if (!JOB_RE.test(key)) return text("Bad job folder", 400);
      let cursor;
      let deleted = 0;
      do {
        const page = await env.BUCKET.list({ prefix: key, cursor });
        if (page.objects.length) {
          await env.BUCKET.delete(page.objects.map((o) => o.key));
          deleted += page.objects.length;
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return Response.json({ ok: true, deleted }, { headers: cors });
    }

    return text("Method not allowed", 405);
  },
};
