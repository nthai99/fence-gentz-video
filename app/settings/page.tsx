"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Logo from "../Logo";
import { BUSINESS_FIELDS, DEFAULT_BUSINESS, type BusinessProfile } from "@/lib/business";

type LoadState = "loading" | "ready" | "error";

export default function SettingsPage() {
  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_BUSINESS);
  const [saved, setSaved] = useState<BusinessProfile>(DEFAULT_BUSINESS);
  const [state, setState] = useState<LoadState>("loading");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [source, setSource] = useState<"saved" | "default">("default");
  const [warning, setWarning] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (!res.ok) throw new Error();
        const data = await res.json();
        setProfile(data.profile);
        setSaved(data.profile);
        setUpdatedAt(data.updatedAt);
        setSource(data.source);
        setWarning(data.warning || "");
        setState("ready");
      })
      .catch(() => setState("error"));
  }, []);

  const dirty = useMemo(() => JSON.stringify(profile) !== JSON.stringify(saved), [profile, saved]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profile }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Save failed");
      setProfile(data.profile);
      setSaved(data.profile);
      setUpdatedAt(data.updatedAt);
      setSource("saved");
      setWarning("");
      setMsg({ kind: "ok", text: "Saved. New videos will use this info." });
    } catch (err) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  }

  function resetDefaults() {
    if (!confirm("Replace the form with the original info from the website? You still need to tap Save.")) return;
    setProfile(DEFAULT_BUSINESS);
    setMsg(null);
  }

  const set = (key: keyof BusinessProfile, value: string) => {
    setProfile((p) => ({ ...p, [key]: value }));
    setMsg(null);
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <Logo />
            <div>
              <div className="brand-name">Business info</div>
              <div className="brand-sub">What the AI says about Fence Gentz</div>
            </div>
          </div>
          <Link className="link-btn" href="/">
            ← Back
          </Link>
        </div>
      </header>

      <main className="container">
        <p className="hint" style={{ marginTop: 0 }}>
          Every new video uses this info for the voice-over, caption and hashtags. Keep it short and true; the AI
          won&apos;t invent prices, warranties or awards.
        </p>

        {state === "loading" && (
          <section className="card status">
            <div className="spinner" />
            <div className="status-sub">Loading…</div>
          </section>
        )}
        {state === "error" && <div className="alert">Couldn&apos;t load settings. Refresh to try again.</div>}

        {state === "ready" && (
          <>
            {warning && <div className="alert">{warning}</div>}
            <section className="card">
              <div className="settings-meta">
                {source === "saved" && updatedAt
                  ? `Last saved ${new Date(updatedAt).toLocaleString()}`
                  : "Using the original info from fencegentztx.com (not edited yet)."}
              </div>
              {BUSINESS_FIELDS.map((f) => (
                <div className="field" key={f.key}>
                  <label htmlFor={`f-${f.key}`}>{f.label}</label>
                  {f.hint && <div className="field-hint">{f.hint}</div>}
                  {f.multiline ? (
                    <textarea
                      id={`f-${f.key}`}
                      className="field-input"
                      value={profile[f.key]}
                      maxLength={f.max}
                      rows={Math.min(10, Math.max(3, profile[f.key].split("\n").length + 1))}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                  ) : (
                    <input
                      id={`f-${f.key}`}
                      className="field-input"
                      value={profile[f.key]}
                      maxLength={f.max}
                      inputMode={f.key === "phone" ? "tel" : f.key === "email" ? "email" : undefined}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                  )}
                </div>
              ))}
              <button className="btn btn-sm" onClick={resetDefaults} type="button">
                Reset to website info
              </button>
            </section>

            <div className="generate-bar">
              {msg && (
                <div className={msg.kind === "ok" ? "save-ok" : "alert"} role="status">
                  {msg.text}
                </div>
              )}
              <button className="btn btn-primary btn-lg" onClick={save} disabled={saving || !dirty}>
                {saving ? "Saving…" : dirty ? "Save" : "Saved"}
              </button>
            </div>
          </>
        )}
      </main>
    </>
  );
}
