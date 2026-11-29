"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Logo from "../Logo";

type Item = {
  jobId: string;
  createdAt: string;
  status: "processing" | "done" | "failed";
  title?: string;
  caption?: string;
  videoUrl?: string;
  error?: string;
  idea?: string;
  posted: boolean;
  postedAt?: string | null;
};

type Filter = "all" | "todo" | "posted";

const ymd = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function LibraryPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/history", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setItems(data.items);
      setError("");
    } catch (e) {
      setError((e as Error).message || "Couldn't load the library.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Keep refreshing while something is still being made.
  useEffect(() => {
    if (!items?.some((i) => i.status === "processing")) return;
    const t = setTimeout(load, 15_000);
    return () => clearTimeout(t);
  }, [items, load]);

  function replace(item: Item) {
    setItems((list) => list?.map((i) => (i.jobId === item.jobId ? item : i)) ?? null);
  }
  function remove(jobId: string) {
    setItems((list) => list?.filter((i) => i.jobId !== jobId) ?? null);
  }

  async function logout() {
    await fetch("/api/login", { method: "DELETE" }).catch(() => {});
    window.location.href = "/login";
  }

  const counts = {
    all: items?.length ?? 0,
    todo: items?.filter((i) => i.status === "done" && !i.posted).length ?? 0,
    posted: items?.filter((i) => i.posted).length ?? 0,
  };
  const shown =
    items?.filter((i) => (filter === "all" ? true : filter === "posted" ? i.posted : i.status === "done" && !i.posted)) ??
    [];

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <Logo />
            <div>
              <div className="brand-name">Library</div>
              <div className="brand-sub">
                Every video you&apos;ve made
                {process.env.NEXT_PUBLIC_APP_VARIANT ? ` · ${process.env.NEXT_PUBLIC_APP_VARIANT}` : ""}
              </div>
            </div>
          </div>
          <div className="header-actions">
            <Link className="link-btn" href="/">
              ← Back
            </Link>
            <button className="link-btn" onClick={logout}>
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <div className="tabs" role="tablist">
          {(
            [
              ["all", "All"],
              ["todo", "Not posted"],
              ["posted", "Posted"],
            ] as [Filter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={filter === key}
              className={`tab${filter === key ? " tab-on" : ""}`}
              onClick={() => setFilter(key)}
            >
              {label} <span className="tab-count">{counts[key]}</span>
            </button>
          ))}
        </div>

        {error && <div className="alert">{error}</div>}

        {items === null && !error && (
          <section className="card status">
            <div className="spinner" />
            <div className="status-sub">Loading…</div>
          </section>
        )}

        {items && shown.length === 0 && (
          <section className="card status">
            <div className="status-step">
              {items.length === 0 ? "No videos yet" : filter === "posted" ? "Nothing marked as posted yet" : "All caught up"}
            </div>
            <div className="status-sub">
              {items.length === 0 ? (
                <>
                  Videos you make show up here. <Link href="/">Make one</Link>
                </>
              ) : (
                "Nothing in this list."
              )}
            </div>
          </section>
        )}

        <ul className="lib-list">
          {shown.map((item) => (
            <LibraryCard key={item.jobId} item={item} onChange={replace} onDelete={remove} />
          ))}
        </ul>
      </main>
    </>
  );
}

function LibraryCard({
  item,
  onChange,
  onDelete,
}: {
  item: Item;
  onChange: (i: Item) => void;
  onDelete: (jobId: string) => void;
}) {
  const [caption, setCaption] = useState(item.caption || "");
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => setCaption(item.caption || ""), [item.caption]);
  const dirty = caption !== (item.caption || "");

  function flash(text: string) {
    setNote(text);
    setTimeout(() => setNote(""), 2000);
  }

  async function patch(body: { posted?: boolean; caption?: string }) {
    setBusy(true);
    try {
      const res = await fetch(`/api/history/${item.jobId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onChange(data.item);
      return true;
    } catch (e) {
      flash((e as Error).message || "Couldn't save");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      flash("Copied!");
    } catch {
      setOpen(true);
      flash("Select the text and copy it");
    }
  }

  async function remove() {
    const label = item.title ? `"${item.title}"` : "this video";
    if (!confirm(`Delete ${label}? The video is removed from the Library and the server. This can't be undone.`)) return;
    setBusy(true);
    const res = await fetch(`/api/history/${item.jobId}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (res?.ok || res?.status === 404) return onDelete(item.jobId);
    const data = await res?.json().catch(() => null);
    flash(data?.error || "Couldn't delete");
  }

  const done = item.status === "done";

  return (
    <li className={`card lib-item${item.posted ? " lib-posted" : ""}`}>
      <div className="lib-head">
        <span className="lib-date">{when(item.createdAt)}</span>
        {item.status === "processing" && <span className="badge badge-wait">Making…</span>}
        {item.status === "failed" && <span className="badge badge-fail">Failed</span>}
        {done && (item.posted ? <span className="badge badge-ok">✓ Posted</span> : <span className="badge">Not posted</span>)}
      </div>

      <div className="lib-title">
        {item.title || (item.status === "processing" ? "Video in progress" : item.status === "failed" ? "Video failed" : "Untitled video")}
      </div>
      {item.status === "failed" && item.error && <div className="lib-error">{item.error}</div>}

      {done && (
        <>
          {playing && item.videoUrl ? (
            <video className="player lib-player" src={item.videoUrl} controls playsInline autoPlay />
          ) : (
            <button className="lib-play" onClick={() => setPlaying(true)} disabled={!item.videoUrl}>
              ▶ Watch
            </button>
          )}

          <div className="row lib-actions">
            <a className="btn btn-primary" href={`/api/jobs/${item.jobId}/download?date=${ymd(item.createdAt)}`}>
              ⬇ Video
            </a>
            <button className="btn btn-wood" onClick={copy} disabled={!caption}>
              📋 Copy
            </button>
            <button
              className={`btn${item.posted ? " btn-posted" : ""}`}
              onClick={() => patch({ posted: !item.posted })}
              disabled={busy}
              aria-pressed={item.posted}
              title={item.posted ? "Tap to mark as not posted" : "Tap after you post it"}
            >
              {item.posted ? "✓ Posted" : "☐ Posted"}
            </button>
          </div>

          <details className="lib-caption" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
            <summary>Caption &amp; hashtags</summary>
            <textarea
              className="caption-box"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              aria-label="Caption and hashtags"
            />
            {dirty && (
              <div className="row" style={{ marginTop: 8 }}>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={async () => (await patch({ caption })) && flash("Saved")}
                >
                  Save caption
                </button>
                <button className="btn btn-sm" onClick={() => setCaption(item.caption || "")}>
                  Undo
                </button>
              </div>
            )}
          </details>
        </>
      )}

      <div className="lib-foot">
        {note ? <span className="toast">{note}</span> : <span />}
        <button className="lib-delete" onClick={remove} disabled={busy || item.status === "processing"}>
          🗑 Delete
        </button>
      </div>
    </li>
  );
}
