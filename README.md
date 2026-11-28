# Fence Gentz Video Maker

A small, password-protected web app for the Fence Gentz team (fencegentztx.com).
Upload a few short job-site clips, optionally type or speak the main idea, and get back a
finished video with an AI voice-over, karaoke subtitles and a ready-to-post caption.

Built mobile-first: everything works from a phone browser (pick clips from the camera roll,
dictate the idea, download the MP4, copy the caption).

## How it works

1. **Login**: one shared password (`APP_PASSWORD`). A signed, httpOnly cookie keeps you
   logged in for 30 days. `middleware.ts` guards every page and API route.
2. **Upload**: the browser uploads clips (and an optional voice note) straight to
   **Vercel Blob** via `uploadPresigned()` and `/api/blob` (`handleUploadPresigned` + `issueSignedToken`). Files never pass through
   the Next.js server, so the 4.5 MB serverless body limit doesn't apply. Max 200 MB per file,
   up to 10 clips.
3. **Start the job**: `POST /api/jobs` makes a `job_id` (UUID) and calls the n8n webhook:

   ```http
   POST $N8N_WEBHOOK_URL
   x-tool-secret: $N8N_WEBHOOK_SECRET
   content-type: application/json

   { "job_id": "…", "clip_urls": ["https://….blob.vercel-storage.com/…"], "idea": "…", "idea_audio_url": null,
     "business": { "name": "Fence Gentz", "phone": "832-689-3134", … }, "business_prompt": "- Name: Fence Gentz. …" }
   ```

   The n8n webhook should **respond right away** (e.g. "Respond: Immediately") and do the
   work afterwards; the app waits at most 30 s for the webhook response.
4. **Processing**: n8n joins the clips, writes the script and caption, makes TTS and subtitles,
   renders `final.mp4`, and keeps `"$MEDIA_BASE_URL/<job_id>/status.json"` up to date:

   ```json
   { "status": "processing" | "done" | "failed", "step": "Writing the voice-over…",
     "title": "…", "caption": "…", "hashtags": ["fence", "houston"],
     "video_url": "https://…/final.mp4", "error": "…" }
   ```

   The page polls `GET /api/jobs/<id>` every 5 s (15 min timeout) and shows `step`.
   A missing status.json (404) is reported as `queued`.
5. **Done**: the page shows the video, a **Download MP4** button
   (`/api/jobs/<id>/download` streams `final.mp4` as `fence-gentz-YYYY-MM-DD.mp4`), and an
   editable caption + hashtags with **Copy** and **Download caption .txt**.

### Business info (⚙ Info)

The **⚙ Info** page lets the team edit what the AI knows about Fence Gentz: phone, website,
tagline, call to action, a current promo, service areas, services, facts about the business,
tone of voice and always-include hashtags. It starts with the info from fencegentztx.com.

Saves go to Vercel Blob (`settings/business-profile-*.json`; each save is a new file so the CDN
never serves an old copy, and older versions are deleted). Every job sends the newest profile
to n8n in two forms:

- `business`: the raw fields (`name`, `phone`, `website`, `email`, `tagline`, `callToAction`,
  `about`, `serviceAreas`, `services`, `hours`, `voice`, `promo`, `hashtags`).
- `business_prompt`: a ready-made "ABOUT THE BUSINESS" bullet list to drop into the AI's
  system prompt.

If storage can't be read, the built-in defaults in `lib/business.ts` are sent instead.
**The n8n workflow must use `business_prompt` (and `business.callToAction` / `business.phone`)
instead of its hard-coded business text for edits to take effect.**

### Main idea by voice

The 🎤 button uses the browser's live dictation (Web Speech API: Chrome, Android, Safari on
iOS 14.5+) and appends the words into the text box so you can edit them. If the browser has
no dictation, it records a voice note with `MediaRecorder`, uploads it to Blob, and sends it
to n8n as `idea_audio_url` (n8n should transcribe it).

## Setup

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev                  # http://localhost:3000
```

| Variable | What it is |
| --- | --- |
| `APP_PASSWORD` | Shared team password for the login page |
| `SESSION_SECRET` | Long random string (≥ 16 chars) that signs the login cookie, e.g. `openssl rand -hex 32` |
| `N8N_WEBHOOK_URL` | n8n webhook that starts a render |
| `N8N_WEBHOOK_SECRET` | Sent as the `x-tool-secret` header; check it in n8n |
| `MEDIA_BASE_URL` | Public folder where n8n writes `<job_id>/status.json` and `<job_id>/final.mp4`, e.g. `https://audio.shortsvid.com/fencegentz` (no trailing slash) |
| `BLOB_STORE_ID` (+ `BLOB_WEBHOOK_PUBLIC_KEY`) | Added automatically when you connect a Vercel Blob store (Storage tab → Blob, public) to the project; the SDK authenticates with Vercel's OIDC token. Older stores give `BLOB_READ_WRITE_TOKEN` instead, which also works. For local dev, `vercel env pull` |

Changing `SESSION_SECRET` logs everyone out.

## Deploy (Vercel)

1. Import the repo into Vercel (framework: Next.js).
2. Storage → create a **Blob** store (public) and connect it to the project.
3. Add the other environment variables above, then deploy.

## Notes

- Uploaded clips stay in Vercel Blob. Delete old ones from the Blob dashboard (or add a
  cleanup step in n8n) to keep storage costs down.
- Blob's `onUploadCompleted` callback can't reach `localhost`; that's fine, the app doesn't
  depend on it.
- `final.mp4` and `status.json` must be publicly readable at `MEDIA_BASE_URL`.

## Files

```
middleware.ts                      auth guard (cookie check, 401 for APIs, redirect for pages)
lib/session.ts                     HMAC-signed session cookie + constant-time password check
lib/validate.ts                    UUID / Blob URL checks, MEDIA_BASE_URL helper
app/login/page.tsx                 password form
app/api/login/route.ts             POST = log in, DELETE = log out
app/api/blob/route.ts              Vercel Blob client-upload token endpoint
app/api/jobs/route.ts              starts a job (calls n8n)
app/api/jobs/[id]/route.ts         job status (proxies status.json)
app/api/jobs/[id]/download/route.ts  streams final.mp4 as a download
app/page.tsx                       the main app (clips, idea, generate, result)
app/settings/page.tsx              business info editor
app/api/settings/route.ts          GET/PUT business info
lib/business.ts                    business profile fields, defaults, prompt text
lib/business-store.ts              load/save the profile in Vercel Blob
app/manifest.ts, app/pwa.tsx, public/sw.js, public/icons/  installable app (PWA)
app/globals.css                    styles (mobile-first, wood/green brand)
```
