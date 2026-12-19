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
      className="grid w-full max-w-md grid-cols-4 gap-2 sm:gap-3"
      data-testid="coming-soon-countdown"
    >
      {UNITS.map((u, i) => (
        <div
          key={u.label}
          className={`flex aspect-[5/6] flex-col items-center justify-center gap-1 rounded-2xl border sm:aspect-square ${
            light ? "border-white/25 bg-white/10 backdrop-blur-md" : "border-line bg-surface"
          }`}
        >
          <span
            className="block font-heading text-3xl leading-none tabular-nums sm:text-4xl"
            aria-hidden
          >
            {parts ? String(parts[i]).padStart(2, "0") : "--"}
          </span>
          <span
            className={`text-[10px] font-medium uppercase tracking-[0.2em] ${light ? "text-white/75" : "text-muted"}`}
          >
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
  const [email, setEmail] = useState("");
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    if (!value) return setError("Enter your email.");
    setState("sending");
    setError(null);
    const r = await post("/api/coming-soon/subscribe", { email: value });
    if (r.ok) {
      setEmail(value);
      return setState("done");
    }
    setState("idle");
    setError(r.message ?? "Something went wrong. Please try again.");
  }
  if (state === "done")
    return (
      <div
        role="status"
        className={`flex w-full max-w-md items-center gap-3 rounded-2xl border p-4 text-left ${
          light ? "border-white/25 bg-white/10 backdrop-blur-md" : "border-line bg-surface"
        }`}
        data-testid="coming-soon-subscribed"
      >
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
          style={{
            background: light ? "#fff" : "var(--sf-text)",
            color: light ? "#111" : "var(--sf-bg)",
          }}
          aria-hidden
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="h-5 w-5"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="flex flex-col">
          <span className="font-medium">You&apos;re on the list</span>
          <span className={`text-sm ${light ? "text-white/80" : "text-muted"}`}>
            We&apos;ll email {email} as soon as we open.
          </span>
        </span>
      </div>
    );
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="w-full max-w-md"
      data-testid="coming-soon-signup"
    >
      <div
        className={`flex items-center gap-1 rounded-full border p-1.5 transition-colors focus-within:border-current ${
          light ? "border-white/35 bg-white/10 backdrop-blur-md" : "border-line bg-surface"
        }`}
      >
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
          className={`h-11 min-w-0 flex-1 bg-transparent px-4 text-base outline-none ${
            light ? "text-white placeholder:text-white/70" : "placeholder:text-muted"
          }`}
        />
        <button
          type="submit"
          className="sf-button h-11 shrink-0 !rounded-full !px-5"
          style={light ? { background: "#fff", color: "#111", borderColor: "#fff" } : undefined}
          disabled={state === "sending"}
        >
          {state === "sending" ? "Sending…" : button}
        </button>
      </div>
      {error && (
        <p id="cs-email-error" role="alert" className="mt-2 px-4 text-sm text-error">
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
        <p id="cs-password-error" role="alert" className="mt-2 text-sm text-error">
          {error}
        </p>
      )}
    </form>
  );
}
