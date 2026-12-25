"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { HEADING_SIZE } from "./shared";

type Props = {
  id: string;
  type: "code" | "signup" | "signup_code";
  layout: "image_left" | "image_right" | "center";
  media: ReactNode;
  eyebrow: string;
  heading: string;
  headingSize: string;
  text: string;
  code: string;
  buttonLabel: string;
  buttonLink: string;
  placeholder: string;
  submitLabel: string;
  consent: string;
  privacyLink: string;
  successHeading: string;
  successText: string;
  trigger: string;
  delay: number;
  homeOnly: boolean;
  mobile: boolean;
  frequencyDays: number;
  overlay: number;
  /** Theme editor or preview link: no timing or memory (see below). */
  editor: boolean;
};

const DAY = 86_400_000;
/** The thank-you heading is one size down: it's longer than the offer. */
const SMALLER: Record<string, string> = {
  small: HEADING_SIZE.small!,
  medium: HEADING_SIZE.small!,
  large: HEADING_SIZE.medium!,
};
/** Remembered on the shopper's device: `closed:<time>` or `joined`. */
const keyOf = (id: string) => `cf-popup:${id}`;

function remembered(id: string, days: number): boolean {
  try {
    const v = window.localStorage.getItem(keyOf(id));
    if (!v) return false;
    if (v === "joined") return true;
    const at = Number(v.split(":")[1]);
    return Number.isFinite(at) && Date.now() - at < days * DAY;
  } catch {
    return false;
  }
}
function remember(id: string, value: string) {
  try {
    window.localStorage.setItem(keyOf(id), value);
  } catch {
    // Private browsing: it simply shows again next visit.
  }
}

/**
 * The popup in the browser. Shoppers: opens once per visit by delay, scroll or
 * exit intent, and stays away for the chosen days after closing (for good after
 * signing up). In the theme editor it opens while its section is selected, so
 * merchants see every change at once; on a preview link it opens after 1 second.
 */
export function PopupDialog(p: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const [state, setState] = useState<"form" | "sending" | "done">("form");
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState("");

  const open = useCallback(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const close = useCallback(
    (memo = true) => {
      ref.current?.close();
      if (memo && !p.editor) remember(p.id, `closed:${Date.now()}`);
    },
    [p.editor, p.id],
  );

  // Theme editor: follow the selected section.
  useEffect(() => {
    if (!p.editor) return;
    if (window.parent === window) {
      const t = window.setTimeout(open, 1000);
      return () => window.clearTimeout(t);
    }
    // Added just now: the editor selected it before this preview had it.
    if (document.documentElement.dataset.cfSelected === p.id) open();
    const onMessage = (e: MessageEvent) => {
      const m = e.data as { source?: string; type?: string; section?: string | null } | null;
      if (m?.source !== "cf-editor" || m.type !== "select") return;
      if (m.section === p.id) open();
      else ref.current?.close();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [p.editor, p.id, open]);

  // Shoppers.
  useEffect(() => {
    if (p.editor) return;
    if (p.homeOnly && path !== "/") return;
    const phone = window.matchMedia("(max-width: 767px)").matches;
    if (phone && !p.mobile) return;
    if (remembered(p.id, p.frequencyDays)) return;
    // Once per visit, even when the shopper moves to another page.
    try {
      if (window.sessionStorage.getItem(keyOf(p.id))) return;
    } catch {
      // ignore
    }
    let done = false;
    const show = () => {
      if (done) return;
      done = true;
      cleanup();
      try {
        window.sessionStorage.setItem(keyOf(p.id), "shown");
      } catch {
        // ignore
      }
      open();
    };
    const timers: number[] = [];
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max <= 0 || window.scrollY / max >= 0.5) show();
    };
    const onLeave = (e: MouseEvent) => {
      if (!e.relatedTarget && e.clientY <= 0) show();
    };
    const cleanup = () => {
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("mouseout", onLeave);
    };
    const wait = Math.max(0, p.delay) * 1000;
    if (p.trigger === "scroll") {
      window.addEventListener("scroll", onScroll, { passive: true });
    } else if (p.trigger === "exit" && !phone && window.matchMedia("(pointer: fine)").matches) {
      // Not straight away: give the shopper a moment on the page first.
      timers.push(window.setTimeout(() => document.addEventListener("mouseout", onLeave), wait));
    } else {
      timers.push(window.setTimeout(show, wait));
    }
    return cleanup;
  }, [p.editor, p.homeOnly, p.mobile, p.id, p.frequencyDays, p.trigger, p.delay, path, open]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Enter a valid email.");
    setError(null);
    setState("sending");
    try {
      const res = await fetch("/api/popup/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, section: p.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;
      if (!res.ok) {
        setState("form");
        return setError(json?.message ?? "Something went wrong. Please try again.");
      }
      setRevealed(json?.code ?? "");
      setState("done");
      if (!p.editor) remember(p.id, "joined");
    } catch {
      setState("form");
      setError("Something went wrong. Please try again.");
    }
  }

  const signup = p.type !== "code";
  const center = p.layout === "center";
  const withImage = !center && !!p.media;
  const headingId = `popup-${p.id}-heading`;

  const body =
    state === "done" ? (
      <>
        {p.successHeading && (
          <h2 id={headingId} className={SMALLER[p.headingSize] ?? HEADING_SIZE.medium}>
            {p.successHeading}
          </h2>
        )}
        {p.successText && (revealed || p.type === "signup") && (
          <p className="whitespace-pre-line text-muted">{p.successText}</p>
        )}
        {revealed && <CodeBox code={revealed} />}
        <button
          type="button"
          className="sf-button self-stretch sm:self-auto"
          onClick={() => close(false)}
        >
          {revealed ? "Start shopping" : "Close"}
        </button>
      </>
    ) : (
      <>
        {p.eyebrow && (
          <p className="text-sm font-medium uppercase tracking-wider text-accent">{p.eyebrow}</p>
        )}
        {p.heading && (
          <h2 id={headingId} className={HEADING_SIZE[p.headingSize] ?? HEADING_SIZE.large}>
            {p.heading}
          </h2>
        )}
        {p.text && <p className="whitespace-pre-line text-muted">{p.text}</p>}
        {!signup && p.code && <CodeBox code={p.code} />}
        {!signup && p.buttonLabel && p.buttonLink && (
          // The popup lives in the layout, so it must close itself when the link navigates.
          <Link
            href={p.buttonLink}
            onClick={() => close()}
            className="sf-button self-stretch sm:self-auto"
            {...(!p.buttonLink.startsWith("/") && { rel: "noopener noreferrer" })}
          >
            {p.buttonLabel}
          </Link>
        )}
        {signup && (
          <form onSubmit={onSubmit} noValidate className="w-full" data-testid="popup-signup">
            <div className="flex flex-col gap-2 sm:flex-row sm:gap-0">
              <label htmlFor={`popup-${p.id}-email`} className="sr-only">
                Email
              </label>
              <input
                id={`popup-${p.id}-email`}
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                required
                placeholder={p.placeholder}
                aria-invalid={!!error}
                aria-describedby={error ? `popup-${p.id}-error` : undefined}
                className="h-12 w-full min-w-0 rounded-[var(--sf-button-radius,0.5rem)] border border-line bg-surface px-4 text-base outline-none focus:border-current sm:w-auto sm:flex-1 sm:rounded-r-none sm:border-r-0"
              />
              <button
                type="submit"
                className="sf-button h-12 shrink-0 sm:!rounded-l-none"
                disabled={state === "sending"}
              >
                {state === "sending" ? "Sending…" : p.submitLabel}
              </button>
            </div>
            {error && (
              <p id={`popup-${p.id}-error`} role="alert" className="mt-2 text-sm text-sale">
                {error}
              </p>
            )}
          </form>
        )}
        {signup && (p.consent || p.privacyLink) && (
          <p className="text-xs text-muted">
            {p.consent}{" "}
            {p.privacyLink && (
              // A new tab, so the offer is still there when the shopper comes back.
              <a
                href={p.privacyLink}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-accent underline-offset-2 hover:underline"
              >
                Privacy policy
              </a>
            )}
          </p>
        )}
      </>
    );

  return (
    <dialog
      ref={ref}
      aria-labelledby={headingId}
      data-testid="theme-popup"
      onCancel={() => close()}
      onClick={(e) => {
        // A click on the darkened page around the popup closes it.
        if (e.target === e.currentTarget && !p.editor) close();
      }}
      style={{ ["--popup-overlay" as string]: String(p.overlay / 100) }}
      className={`sf-popup m-auto w-[calc(100%-2rem)] overflow-hidden rounded-[var(--sf-card-radius,0.75rem)] bg-bg p-0 text-ink shadow-2xl ${
        withImage ? "max-w-3xl" : "max-w-lg"
      }`}
    >
      <div className={`relative grid ${withImage ? "md:grid-cols-2" : ""}`}>
        {/* First, so the keyboard starts on it when the popup opens. */}
        <button
          type="button"
          onClick={() => close()}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-bg/80 text-ink backdrop-blur hover:bg-surface"
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
        {withImage && (
          <div
            className={`hidden min-h-full md:block ${p.layout === "image_right" ? "md:order-2" : ""}`}
          >
            {p.media}
          </div>
        )}
        <div
          className={`flex flex-col gap-4 p-6 pt-12 sm:p-10 ${center ? "items-center text-center" : "items-start justify-center"}`}
        >
          {center && p.media}
          {body}
        </div>
      </div>
    </dialog>
  );
}

/** The discount code with a copy button. */
function CodeBox({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex w-full max-w-sm items-center justify-between gap-3 rounded-[var(--sf-card-radius,0.5rem)] border border-dashed border-current px-4 py-3">
      <span className="font-mono text-lg font-semibold tracking-wider" data-testid="popup-code">
        {code}
      </span>
      <button
        type="button"
        className="text-sm font-medium text-accent underline-offset-2 hover:underline"
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(
            () => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            },
            () => undefined,
          );
        }}
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
