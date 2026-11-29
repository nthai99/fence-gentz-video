"use client";

import { uploadPresigned as upload } from "@vercel/blob/client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Logo from "./Logo";
import { InstallButton } from "./pwa";
import { buildCaption } from "@/lib/caption";

const MAX_CLIPS = 10;
const MAX_BYTES = 200 * 1024 * 1024;
const POLL_MS = 5_000;
const TIMEOUT_MS = 15 * 60 * 1000;
// n8n writes status.json within seconds of starting. If it never appears, the
// job was rejected before it began (n8n replies to the webhook right away).
const NO_START_MS = 3 * 60 * 1000;
const JOB_KEY = "fg-current-job";

type SavedJob = { jobId: string; startedAt: number };

function saveJob(job: SavedJob | null) {
  try {
    if (job) localStorage.setItem(JOB_KEY, JSON.stringify(job));
    else localStorage.removeItem(JOB_KEY);
  } catch {}
}

function loadJob(): SavedJob | null {
  try {
    const j = JSON.parse(localStorage.getItem(JOB_KEY) || "null");
    return j && typeof j.jobId === "string" && typeof j.startedAt === "number" ? j : null;
  } catch {
    return null;
  }
}

type Clip = {
  id: string;
  file: File;
  preview: string;
  progress: number; // 0-100
  url?: string; // set once uploaded
};

type JobStatus = {
  status: "queued" | "processing" | "done" | "failed";
  step?: string;
  title?: string;
  caption?: string;
  hashtags?: string[] | string;
  video_url?: string;
  error?: string;
};

type Phase = "edit" | "uploading" | "processing" | "done" | "failed";

type VoiceNote = { url: string; seconds: number } | null;

// ---------- helpers ----------

const EXT_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

function videoType(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  return EXT_TYPES[ext] || "video/mp4";
}

function isVideo(file: File): boolean {
  if (file.type.startsWith("video/")) return true;
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  return ext in EXT_TYPES;
}

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80) || "clip.mp4";
}

function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fmtElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}


// Minimal typing for the Web Speech API (not in lib.dom for all TS versions).
type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognition(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function pickAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

// ---------- page ----------

export default function Home() {
  const [clips, setClips] = useState<Clip[]>([]);
  const [idea, setIdea] = useState("");
  const [voice, setVoice] = useState<VoiceNote>(null);
  const [phase, setPhase] = useState<Phase>("edit");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drag, setDrag] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [caption, setCaption] = useState("");
  const [copied, setCopied] = useState(false);

  // mic state
  const [listening, setListening] = useState(false);
  const [recording, setRecording] = useState(false);
  const [micMsg, setMicMsg] = useState("");
  const [voiceUploading, setVoiceUploading] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);

  const fileInput = useRef<HTMLInputElement>(null);
  const recRef = useRef<SpeechRec | null>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clipsRef = useRef<Clip[]>([]);
  clipsRef.current = clips;

  useEffect(() => {
    setSpeechSupported(!!getSpeechRecognition());
    // Reopened the app while a video was being made: pick the job back up.
    const saved = loadJob();
    if (saved) {
      setJobId(saved.jobId);
      setStartedAt(saved.startedAt);
      setNow(Date.now());
      setPhase("processing");
      poll(saved.jobId, saved.startedAt);
    }
    return () => {
      clipsRef.current.forEach((c) => URL.revokeObjectURL(c.preview));
      if (pollRef.current) clearTimeout(pollRef.current);
      recRef.current?.stop();
      mediaRef.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // tick for elapsed time while working
  useEffect(() => {
    if (phase !== "processing" && phase !== "uploading") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const busy = phase === "uploading" || phase === "processing";

  // ---------- clips ----------

  const addFiles = useCallback((list: FileList | File[]) => {
    setError("");
    const incoming = Array.from(list);
    const rejected: string[] = [];
    const next: Clip[] = [];
    const room = MAX_CLIPS - clipsRef.current.length;
    for (const f of incoming) {
      if (!isVideo(f)) {
        rejected.push(`${f.name}: not a video`);
        continue;
      }
      if (f.size > MAX_BYTES) {
        rejected.push(`${f.name}: over 200 MB`);
        continue;
      }
      if (next.length >= room) {
        rejected.push(`${f.name}: max ${MAX_CLIPS} clips`);
        continue;
      }
      next.push({ id: crypto.randomUUID(), file: f, preview: URL.createObjectURL(f), progress: 0 });
    }
    if (next.length) setClips((c) => [...c, ...next]);
    if (rejected.length) setNotice(`Skipped: ${rejected.join("; ")}`);
    else setNotice("");
  }, []);

  function move(index: number, dir: -1 | 1) {
    setClips((c) => {
      const j = index + dir;
      if (j < 0 || j >= c.length) return c;
      const copy = [...c];
      [copy[index], copy[j]] = [copy[j], copy[index]];
      return copy;
    });
  }

  function removeClip(id: string) {
    setClips((c) => {
      const hit = c.find((x) => x.id === id);
      if (hit) URL.revokeObjectURL(hit.preview);
      return c.filter((x) => x.id !== id);
    });
  }

  // ---------- mic: live dictation, or MediaRecorder fallback ----------

  function startDictation() {
    const Ctor = getSpeechRecognition();
    if (!Ctor) return false;
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    const base = idea.trim() ? idea.replace(/\s+$/, "") + " " : "";
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      setIdea(base + finalText + interim);
    };
    rec.onerror = (e) => {
      setMicMsg(e.error === "not-allowed" ? "Microphone permission was denied." : `Dictation error: ${e.error}`);
    };
    rec.onend = () => {
      setListening(false);
      setIdea(base + finalText);
      recRef.current = null;
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
      setMicMsg("Listening… tap the mic again to stop.");
      return true;
    } catch {
      return false;
    }
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicMsg("Voice input isn't supported in this browser. Please type your idea.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickAudioMime();
      const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      const t0 = Date.now();
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        mediaRef.current = null;
        const type = (mr.mimeType || mime || "audio/webm").split(";")[0];
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type });
        if (blob.size < 1000) {
          setMicMsg("Recording was empty, try again.");
          return;
        }
        setVoiceUploading(true);
        setMicMsg("Uploading voice note…");
        try {
          const res = await upload(`ideas/voice-${Date.now()}.${ext}`, blob, {
            access: "public",
            handleUploadUrl: "/api/blob",
            contentType: type,
          });
          setVoice({ url: res.url, seconds: Math.round((Date.now() - t0) / 1000) });
          setMicMsg("");
        } catch (err) {
          setMicMsg(`Voice note upload failed: ${err instanceof Error ? err.message : "unknown error"}`);
        } finally {
          setVoiceUploading(false);
        }
      };
      mr.start();
      mediaRef.current = mr;
      setRecording(true);
      setMicMsg("Recording voice note… tap the mic again to stop.");
    } catch {
      setMicMsg("Microphone permission was denied.");
    }
  }

  function toggleMic() {
    if (listening) {
      recRef.current?.stop();
      setMicMsg("");
      return;
    }
    if (recording) {
      mediaRef.current?.stop();
      return;
    }
    if (!startDictation()) void startRecording();
  }

  // ---------- generate / poll ----------

  function stopPolling() {
    if (pollRef.current) clearTimeout(pollRef.current);
    pollRef.current = null;
  }

  function poll(id: string, started: number) {
    stopPolling();
    let everStarted = false;
    const tick = async () => {
      if (!everStarted && Date.now() - started > NO_START_MS) {
        setError(
          "The video server never started this job (no progress after 3 minutes). Check that the n8n workflow is active, then try again.",
        );
        setPhase("failed");
        return;
      }
      if (Date.now() - started > TIMEOUT_MS) {
        setError("This is taking longer than 15 minutes. The video may still finish; try Retry later or start over.");
        setPhase("failed");
        return;
      }
      try {
        const res = await fetch(`/api/jobs/${id}`, { cache: "no-store" });
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (res.ok) {
          const s = (await res.json()) as JobStatus;
          if (s.status !== "queued") everStarted = true;
          setStatus(s);
          if (s.status === "done") {
            setCaption(buildCaption(s));
            setPhase("done");
            syncLibrary(id, started);
            return;
          }
          if (s.status === "failed") {
            setError(s.error || "The video could not be made.");
            setPhase("failed");
            return;
          }
        }
        // non-OK responses are treated as transient; keep polling
      } catch {
        // network hiccup; keep polling
      }
      pollRef.current = setTimeout(tick, POLL_MS);
    };
    pollRef.current = setTimeout(tick, 1500);
  }

  async function generate() {
    if (!clips.length || busy) return;
    if (listening) recRef.current?.stop();
    if (recording) mediaRef.current?.stop();
    setError("");
    setNotice("");
    setStatus(null);
    setPhase("uploading");
    const t0 = Date.now();
    setStartedAt(t0);
    setNow(t0);

    try {
      // Upload clips that are not uploaded yet (a Retry reuses finished uploads).
      const urls: string[] = [];
      for (const clip of clipsRef.current) {
        if (clip.url) {
          urls.push(clip.url);
          continue;
        }
        const res = await upload(`clips/${Date.now()}-${safeName(clip.file.name)}`, clip.file, {
          access: "public",
          handleUploadUrl: "/api/blob",
          contentType: videoType(clip.file),
          multipart: clip.file.size > 20 * 1024 * 1024,
          onUploadProgress: ({ percentage }) =>
            setClips((c) => c.map((x) => (x.id === clip.id ? { ...x, progress: percentage } : x))),
        });
        setClips((c) => c.map((x) => (x.id === clip.id ? { ...x, progress: 100, url: res.url } : x)));
        urls.push(res.url);
      }

      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clipUrls: urls, idea: idea.trim() || undefined, ideaAudioUrl: voice?.url }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.jobId) throw new Error(data.error || `Could not start the job (HTTP ${res.status})`);

      setJobId(data.jobId);
      setPhase("processing");
      const started = Date.now();
      setStartedAt(started);
      saveJob({ jobId: data.jobId, startedAt: started });
      poll(data.jobId, started);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setPhase("failed");
    }
  }

  function retry() {
    if (!clips.length) {
      // Job was resumed after reopening the app, so the clips aren't here any more.
      startNew();
      return;
    }
    // Timed out while the server may still be working: resume polling the same job.
    if (jobId && status?.status !== "failed" && error.startsWith("This is taking longer")) {
      setError("");
      setPhase("processing");
      const started = Date.now();
      setStartedAt(started);
      saveJob({ jobId, startedAt: started });
      poll(jobId, started);
      return;
    }
    setJobId(null);
    saveJob(null);
    void generate();
  }

  function startNew() {
    stopPolling();
    saveJob(null);
    recRef.current?.stop();
    mediaRef.current?.stop();
    clips.forEach((c) => URL.revokeObjectURL(c.preview));
    setClips([]);
    setIdea("");
    setVoice(null);
    setPhase("edit");
    setError("");
    setNotice("");
    setJobId(null);
    setStatus(null);
    setCaption("");
    setMicMsg("");
    setCopied(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Make sure the finished video is in the Library, and show the caption saved
  // there (it may have been edited in the Library already).
  const savedCaptionRef = useRef("");
  async function syncLibrary(id: string, started: number) {
    try {
      const res = await fetch("/api/history", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: id, startedAt: started }),
      });
      if (!res.ok) return;
      const { item } = await res.json();
      if (item?.caption) {
        savedCaptionRef.current = item.caption;
        setCaption(item.caption);
      }
    } catch {
      /* the Library is a convenience; the video is still downloadable here */
    }
  }

  async function saveCaptionToLibrary() {
    if (!jobId || caption === savedCaptionRef.current) return;
    const text = caption;
    const res = await fetch(`/api/history/${jobId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ caption: text }),
    }).catch(() => null);
    if (res?.ok) savedCaptionRef.current = text;
  }

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(caption);
    } catch {
      const ta = document.getElementById("caption") as HTMLTextAreaElement | null;
      ta?.select();
      document.execCommand("copy");
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function downloadCaption() {
    const blob = new Blob([caption], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const d = new Date();
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    a.download = `fence-gentz-caption-${ymd}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- render ----------

  const uploadedCount = clips.filter((c) => c.url).length;
  const stepText =
    phase === "uploading"
      ? `Uploading clips (${Math.min(uploadedCount + 1, clips.length)} of ${clips.length})…`
      : !status || status.status === "queued"
        ? "Waiting for the video server to pick up the job…"
        : status.step || "Working on your video…";

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <Logo />
            <div>
              <div className="brand-name">Fence Gentz Video Maker</div>
              <div className="brand-sub">
                Clips in, finished video out
                {process.env.NEXT_PUBLIC_APP_VARIANT ? ` · ${process.env.NEXT_PUBLIC_APP_VARIANT}` : ""}
              </div>
            </div>
          </div>
          <div className="header-actions">
            <Link className="link-btn" href="/library">
              📚 Library
            </Link>
            <a className="link-btn" href="/settings" aria-label="Business info settings">
              ⚙ Info
            </a>
          </div>
        </div>
      </header>

      <main className="container">
        <InstallButton />
        {phase === "done" && status ? (
          <section className="card">
            <h2 className="success-title">✅ {status.title || "Your video is ready"}</h2>
            {status.video_url || jobId ? (
              <video
                className="player"
                src={status.video_url || `/api/jobs/${jobId}/download`}
                controls
                playsInline
                preload="metadata"
              />
            ) : null}
            <div className="row" style={{ marginBottom: 18 }}>
              <a className="btn btn-primary" href={`/api/jobs/${jobId}/download`}>
                ⬇ Download MP4
              </a>
              <span className="spacer" />
              <button className="btn" onClick={startNew}>
                Start new
              </button>
            </div>

            <h2>Caption &amp; hashtags</h2>
            <p className="hint">Edit if you like, then copy it into your post.</p>
            <textarea
              id="caption"
              className="caption-box"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              onBlur={saveCaptionToLibrary}
            />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn btn-wood" onClick={copyCaption} disabled={!caption}>
                📋 Copy
              </button>
              <button className="btn" onClick={downloadCaption} disabled={!caption}>
                Download caption .txt
              </button>
              {copied && <span className="toast">Copied!</span>}
            </div>
            <p className="hint" style={{ marginTop: 14, marginBottom: 0 }}>
              Saved in your <a href="/library">📚 Library</a>, so you can download it and the caption again later.
            </p>
          </section>
        ) : busy ? (
          <section className="card status" aria-live="polite">
            <div className="spinner" />
            <div className="status-step">{stepText}</div>
            <div className="status-sub">
              {phase === "processing"
                ? `Elapsed ${fmtElapsed(now - startedAt)} · usually a few minutes. You can close the app; it picks up where it left off when you come back.`
                : "Keep this tab open until uploads finish."}
            </div>
            {phase === "uploading" && (
              <ul className="clips" style={{ textAlign: "left" }}>
                {clips.map((c, i) => (
                  <li key={c.id} className="clip" style={{ gridTemplateColumns: "28px 1fr" }}>
                    <span className="clip-num">{i + 1}</span>
                    <div className="clip-meta">
                      <div className="clip-name">{c.file.name}</div>
                      <div className="progress">
                        <span style={{ width: `${c.progress}%` }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <>
            {phase === "failed" && (
              <section className="card">
                <div className="alert">{error || "Something went wrong."}</div>
                <div className="row">
                  {clips.length > 0 && (
                    <button className="btn btn-primary" onClick={retry}>
                      ↻ Retry
                    </button>
                  )}
                  <button className={clips.length ? "btn" : "btn btn-primary"} onClick={startNew}>
                    Start new
                  </button>
                </div>
              </section>
            )}

            <section className="card">
              <h2>1. Add your clips</h2>
              <p className="hint">Up to {MAX_CLIPS} short videos, in the order they should play.</p>
              <div
                className={`dropzone${drag ? " drag" : ""}${clips.length >= MAX_CLIPS ? " disabled" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => clips.length < MAX_CLIPS && fileInput.current?.click()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
                }}
              >
                <div style={{ fontSize: "1.8rem" }}>🎬</div>
                <strong>Tap to choose videos</strong> or drag them here
                <div className="small">
                  {clips.length}/{MAX_CLIPS} clips · MP4, MOV or WebM · max 200 MB each
                </div>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/*"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              {notice && <p className="hint" style={{ marginTop: 10, color: "var(--danger)" }}>{notice}</p>}

              {clips.length > 0 && (
                <ul className="clips">
                  {clips.map((c, i) => (
                    <li key={c.id} className="clip">
                      <span className="clip-num">{i + 1}</span>
                      <video className="clip-thumb" src={`${c.preview}#t=0.1`} muted playsInline preload="metadata" />
                      <div className="clip-meta">
                        <div className="clip-name" title={c.file.name}>
                          {c.file.name}
                        </div>
                        <div className="clip-sub">
                          {fmtSize(c.file.size)}
                          {c.url ? " · uploaded" : ""}
                        </div>
                      </div>
                      <div className="clip-actions">
                        <button className="icon-btn" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                          ↑
                        </button>
                        <button
                          className="icon-btn"
                          aria-label="Move down"
                          onClick={() => move(i, 1)}
                          disabled={i === clips.length - 1}
                        >
                          ↓
                        </button>
                        <button className="icon-btn" aria-label="Remove" onClick={() => removeClip(c.id)}>
                          ✕
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card">
              <h2>2. Main idea (optional)</h2>
              <p className="hint">
                What should the video say? E.g. “New 6ft cedar privacy fence in Cypress, done in one day.” Type it or
                tap 🎤 to talk.
              </p>
              <div className="idea-wrap">
                <textarea
                  value={idea}
                  onChange={(e) => setIdea(e.target.value)}
                  placeholder="Leave blank and the AI will figure it out from the clips."
                  maxLength={4000}
                />
                <button
                  type="button"
                  className={`mic${listening || recording ? " on" : ""}`}
                  onClick={toggleMic}
                  disabled={voiceUploading}
                  aria-label={listening || recording ? "Stop voice input" : "Start voice input"}
                  title={speechSupported ? "Dictate" : "Record a voice note"}
                >
                  {listening || recording ? "■" : "🎤"}
                </button>
              </div>
              <div className="mic-status">{micMsg}</div>
              {voice && (
                <div className="chip">
                  🎙 Voice note attached ({voice.seconds}s)
                  <button aria-label="Remove voice note" onClick={() => setVoice(null)}>
                    ✕
                  </button>
                </div>
              )}
            </section>

            <div className="generate-bar">
            <button
              className="btn btn-primary btn-lg"
              onClick={phase === "failed" ? retry : generate}
              disabled={!clips.length || voiceUploading}
            >
              {clips.length ? `Generate video from ${clips.length} clip${clips.length > 1 ? "s" : ""}` : "Add clips to start"}
            </button>
            </div>
          </>
        )}
      </main>
    </>
  );
}
