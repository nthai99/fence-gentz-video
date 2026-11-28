"use client";

import { useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// Chrome can fire beforeinstallprompt before React mounts the button, so keep
// the event at module level and notify any mounted button.
let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Skip in dev so hot reload isn't served stale files.
    if (process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}

const DISMISS_KEY = "fg-install-dismissed";

export function InstallButton() {
  const [mode, setMode] = useState<"hidden" | "prompt" | "ios">("hidden");
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    const update = () => {
      if (isStandalone()) return setMode("hidden");
      let dismissed = false;
      try {
        dismissed = localStorage.getItem(DISMISS_KEY) === "1";
      } catch {}
      if (dismissed) return setMode("hidden");
      if (deferred) return setMode("prompt");
      if (isIOS()) return setMode("ios");
      setMode("hidden");
    };
    update();
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);

  if (mode === "hidden") return null;

  async function install() {
    if (!deferred) return;
    const ev = deferred;
    deferred = null;
    await ev.prompt();
    await ev.userChoice.catch(() => null);
    notify();
  }

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setMode("hidden");
  }

  return (
    <div className="install-bar">
      <span className="install-text">📲 Install Fence Gentz on your phone for one-tap access.</span>
      <button
        className="btn btn-wood btn-sm"
        onClick={mode === "prompt" ? install : () => setShowHint((v) => !v)}
      >
        Install app
      </button>
      <button className="install-x" aria-label="Hide install tip" onClick={dismiss}>
        ✕
      </button>
      {mode === "ios" && showHint && (
        <div className="install-hint">
          Tap <strong>Share</strong> <span aria-hidden="true">(□↑)</span>, then <strong>Add to Home Screen</strong>.
        </div>
      )}
    </div>
  );
}
