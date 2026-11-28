"use client";

import { useState } from "react";
import Logo from "../Logo";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        window.location.href = "/";
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Login failed");
    } catch {
      setError("Network error, try again");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-wrap">
      <div className="login-card">
        <div className="login-head">
          <Logo />
          <h1>Fence Gentz Video Maker</h1>
          <p>Team access only</p>
        </div>
        <form className="login-body" onSubmit={onSubmit}>
          {error && <div className="alert">{error}</div>}
          <label htmlFor="pw">Password</label>
          <input
            id="pw"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy || !password}>
            {busy ? "Checking…" : "Log in"}
          </button>
        </form>
        <div className="login-foot">fencegentztx.com · NW Houston</div>
      </div>
    </main>
  );
}
