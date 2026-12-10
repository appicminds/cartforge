"use client";

import { useEffect, useState, type FormEvent } from "react";

const UNITS = [
  { label: "Days", ms: 86_400_000 },
  { label: "Hours", ms: 3_600_000 },
  { label: "Minutes", ms: 60_000 },
  { label: "Seconds", ms: 1000 },
] as const;

function split(ms: number): number[] {
  let left = Math.max(0, ms);
  return UNITS.map((u) => {
    const n = Math.floor(left / u.ms);
    left -= n * u.ms;
    return n;
  });
}

/** Days / hours / minutes / seconds to the opening; the page shows the date itself too. */
export function Countdown({ to, light = false }: { to: string; light?: boolean }) {
  const target = new Date(to).getTime();
  // Rendered on the server first: start from null so the first client render matches.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const parts = now === null ? null : split(target - now);
  if (parts && target - (now ?? 0) <= 0) return null;
  return (
    <div
      role="timer"
      aria-label="Time until we open"
      className="grid max-w-md grid-cols-4 gap-2 sm:gap-3"
      data-testid="coming-soon-countdown"
    >
      {UNITS.map((u, i) => (
        <div
          key={u.label}
          className={`rounded-[var(--sf-radius)] border px-1 py-3 text-center ${
            light ? "border-white/30 bg-white/10" : "border-line bg-surface"
          }`}
        >
          <span className="block font-heading text-2xl tabular-nums sm:text-3xl" aria-hidden>
            {parts ? String(parts[i]).padStart(2, "0") : "--"}
          </span>
          <span className={`text-[11px] uppercase tracking-widest ${light ? "" : "text-muted"}`}>
            {u.label}
          </span>
        </div>
      ))}
    </div>
  );
}

async function post(path: string, body: unknown): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    return { ok: false, message: data?.message };
  } catch {
    return { ok: false };
  }
}

/** "Notify me": joins the store's email list. */
export function SignupForm({ button, light = false }: { button: string; light?: boolean }) {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    if (!email) return setError("Enter your email.");
    setState("sending");
    setError(null);
    const r = await post("/api/coming-soon/subscribe", { email });
    if (r.ok) return setState("done");
    setState("idle");
    setError(r.message ?? "Something went wrong. Please try again.");
  }
  if (state === "done")
    return (
      <p role="status" className="text-base font-medium" data-testid="coming-soon-subscribed">
        Thank you! We'll email you as soon as we open.
      </p>
    );
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="w-full max-w-md"
      data-testid="coming-soon-signup"
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="cs-email" className="sr-only">
          Email
        </label>
        <input
          id="cs-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          placeholder="Your email"
          aria-invalid={!!error}
          aria-describedby={error ? "cs-email-error" : undefined}
          className={`sf-field min-w-0 flex-1 ${light ? "border-white/40 bg-white/10 text-white placeholder:text-white/70" : ""}`}
        />
        <button
          type="submit"
          className="sf-button shrink-0"
          style={light ? { background: "#fff", color: "#111", borderColor: "#fff" } : undefined}
          disabled={state === "sending"}
        >
          {state === "sending" ? "Sending…" : button}
        </button>
      </div>
      {error && (
        <p id="cs-email-error" role="alert" className="mt-2 text-sm text-sale">
          {error}
        </p>
      )}
    </form>
  );
}

/** For testers: the store's coming-soon password lets them in. */
export function PasswordForm({ light = false }: { light?: boolean }) {
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    if (!password) return setError("Enter the password.");
    setSending(true);
    setError(null);
    const r = await post("/api/coming-soon/unlock", { password });
    if (r.ok) {
      window.location.assign("/");
      return;
    }
    setSending(false);
    setError(r.message ?? "That password isn't right.");
  }
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`text-sm underline underline-offset-4 ${light ? "" : "text-muted hover:text-ink"}`}
        data-testid="coming-soon-password-open"
      >
        Have a password? Enter the store
      </button>
    );
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="w-full max-w-sm"
      data-testid="coming-soon-password"
    >
      <div className="flex gap-2">
        <label htmlFor="cs-password" className="sr-only">
          Password
        </label>
        <input
          id="cs-password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          placeholder="Password"
          aria-invalid={!!error}
          aria-describedby={error ? "cs-password-error" : undefined}
          className={`sf-field min-w-0 flex-1 ${light ? "border-white/40 bg-white/10 text-white placeholder:text-white/70" : ""}`}
        />
        <button
          type="submit"
          className="sf-button shrink-0"
          data-variant="outline"
          style={light ? { color: "#fff", borderColor: "#fff" } : undefined}
          disabled={sending}
        >
          {sending ? "Checking…" : "Enter"}
        </button>
      </div>
      {error && (
        <p id="cs-password-error" role="alert" className="mt-2 text-sm text-sale">
          {error}
        </p>
      )}
    </form>
  );
}
