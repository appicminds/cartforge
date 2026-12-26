"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  LocalizedText,
  SignupElement,
  SignupLayout,
  StorefrontSignupForm,
  StorefrontSignupResult,
} from "@cartforge/types";
import type { SignupAnswer, SignupInput } from "@/app/actions/popups";

/**
 * One signup form, drawn only with the theme's own look: its fonts, colour schemes,
 * buttons (`sf-button`), fields (`sf-field`) and corners. The form picks a layout, a scheme
 * and a photo; nothing here carries a colour or font of ShopsYard's (docs/APPS.md §7.1).
 */

type El = Omit<SignupElement, "media_id"> & { image_url?: string | null };
export type Step = { kind: "form" } | { kind: "done"; result: StorefrontSignupResult };

export interface CardProps {
  form: StorefrontSignupForm;
  lang: string;
  storeName: string;
  consentText: string;
  step: Step;
  /** Phones: a bottom sheet or a centred card (the form's choice). */
  phone?: boolean;
  /** The designer's preview: no animation, the countdown shows sample time. */
  preview?: boolean;
  onSubmit: (input: SignupInput) => Promise<SignupAnswer>;
  onDone: (result: StorefrontSignupResult) => void;
  onClose: () => void;
}

const pick = (t: LocalizedText | undefined, lang: string, store: string) => {
  if (!t) return "";
  const v = t[lang] ?? Object.values(t)[0] ?? "";
  return v.replaceAll("{store}", store);
};

/** Layouts that show a big photo beside the words. */
const PHOTO_LAYOUTS: SignupLayout[] = ["classic_split", "offset_frame", "colour_panel"];

export function SignupCard(p: CardProps) {
  const { form } = p;
  const layout = form.design.layout;
  const scheme = form.design.scheme ? `sf-scheme-${form.design.scheme}` : "";
  const titleId = useId();

  const body =
    p.step.kind === "done" ? (
      <Success {...p} result={p.step.result} titleId={titleId} />
    ) : (
      <SignupFields {...p} titleId={titleId} />
    );

  if (form.type === "bar")
    return (
      <div
        role="region"
        aria-labelledby={titleId}
        className={`sfp-bar ${scheme} relative border-b border-line bg-accent text-on-accent`}
      >
        <div className="sf-container flex flex-wrap items-center justify-center gap-x-4 gap-y-2 py-2.5 pr-10 text-sm">
          {body}
        </div>
        <CloseButton onClose={p.onClose} className="text-on-accent" />
      </div>
    );

  if (form.type === "embedded")
    return (
      <section
        aria-labelledby={titleId}
        className={`sfp-embedded ${scheme || "bg-surface"} border-t border-line`}
      >
        <div className="sf-container mx-auto max-w-xl py-12 text-center">{body}</div>
      </section>
    );

  const photo = PHOTO_LAYOUTS.includes(layout) ? form.design.image_url : null;
  const breakout = layout === "product_breakout" ? form.design.image_url : null;

  const card = (
    <div
      className={`sfp-card relative w-full overflow-visible rounded-[var(--sf-box-radius)] bg-bg text-ink shadow-2xl ${scheme} ${
        form.type === "slide_in" ? "max-w-[22rem]" : photo ? "max-w-[46rem]" : "max-w-[28rem]"
      }`}
    >
      <CloseButton onClose={p.onClose} />
      <div className={photo ? "grid sm:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : ""}>
        {photo && <Photo layout={layout} url={photo} />}
        <div
          className={`flex flex-col justify-center gap-3 px-6 pb-7 ${
            form.type === "slide_in" ? "pt-0" : "pt-9"
          } text-center sm:px-9 ${
            layout === "colour_panel" ? "bg-accent text-on-accent sfp-on-accent" : ""
          } ${breakout ? "sm:pr-28" : ""}`}
        >
          {body}
        </div>
      </div>
      {breakout && (
        <img
          src={breakout}
          alt=""
          className="pointer-events-none absolute -right-6 -top-10 hidden h-44 w-32 rounded-[var(--sf-card-radius)] object-cover shadow-xl sm:block"
        />
      )}
    </div>
  );

  if (form.type === "slide_in")
    return (
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        className={`sfp-slide fixed bottom-4 right-4 z-50 w-[min(22rem,calc(100vw-2rem))] ${
          p.preview ? "" : "motion-safe:animate-[sfp-up_.35s_ease-out]"
        }`}
      >
        {card}
      </div>
    );

  // Popup: centred over a dimmed page; on phones a bottom sheet unless the form says centred.
  const sheet = p.phone !== false && form.design.mobile === "sheet";
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={`sfp-overlay fixed inset-0 z-50 flex justify-center bg-black/45 ${
        sheet ? "items-end sm:items-center sm:p-4" : "items-center p-4"
      }`}
      onClick={(e) => e.target === e.currentTarget && p.onClose()}
    >
      <div
        className={`flex w-full justify-center ${
          sheet
            ? "sfp-sheet max-sm:[&>.sfp-card]:max-w-none max-sm:[&>.sfp-card]:rounded-b-none"
            : ""
        } ${p.preview ? "" : "motion-safe:animate-[sfp-in_.3s_ease-out]"}`}
      >
        {card}
      </div>
    </div>
  );
}

function Photo({ layout, url }: { layout: SignupLayout; url: string }) {
  if (layout === "offset_frame")
    return (
      <div className="relative hidden p-6 sm:block">
        <span
          aria-hidden
          className="absolute inset-6 translate-x-3 translate-y-3 rounded-[var(--sf-card-radius)] border border-ink/40"
        />
        <img
          src={url}
          alt=""
          className="relative h-full min-h-72 w-full rounded-[var(--sf-card-radius)] object-cover"
        />
      </div>
    );
  return (
    <img
      src={url}
      alt=""
      className={`hidden h-full min-h-80 w-full object-cover sm:block ${
        layout === "colour_panel"
          ? "rounded-l-[var(--sf-box-radius)]"
          : "rounded-l-[var(--sf-box-radius)]"
      }`}
    />
  );
}

function CloseButton({ onClose, className = "" }: { onClose: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className={`absolute right-2 top-2 z-10 grid size-9 place-items-center rounded-full text-xl leading-none opacity-70 hover:opacity-100 ${className}`}
    >
      <span aria-hidden>×</span>
    </button>
  );
}

const FIELD_TYPES = { email: "email", first_name: "text", phone: "tel", birthday: "date" } as const;
const FIELD_NAMES: Record<keyof typeof FIELD_TYPES, string> = {
  email: "Email",
  first_name: "First name",
  phone: "Phone",
  birthday: "Birthday",
};
const AUTOCOMPLETE = { email: "email", first_name: "given-name", phone: "tel", birthday: "bday" };

function SignupFields(p: CardProps & { titleId: string }) {
  const { form, lang, storeName } = p;
  const els = form.elements as El[];
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const opened = useRef(Date.now());
  const bar = form.type === "bar";
  const hasConsent = els.some((e) => e.type === "consent");
  const headingIdx = els.findIndex((e) => e.type === "heading");
  const button = els.find((e) => e.type === "button");
  const arrow = pick(button?.text, lang, storeName) === "→";

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (p.preview) return;
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => {
      const v = fd.get(k);
      return typeof v === "string" && v.trim() ? v.trim() : undefined;
    };
    setPending(true);
    setError(null);
    setFieldErrors({});
    const answer = await p.onSubmit({
      email: s("email") ?? "",
      first_name: s("first_name"),
      phone: s("phone"),
      birthday: s("birthday"),
      ...(hasConsent && { consent: fd.get("consent") === "on" }),
      website: s("website"),
      elapsed_ms: Date.now() - opened.current,
      page: window.location.pathname,
    });
    setPending(false);
    if (answer.ok) p.onDone(answer.result);
    else {
      setError(answer.message);
      setFieldErrors(answer.fields ?? {});
    }
  };

  const fields: ReactNode[] = [];
  const parts: ReactNode[] = [];
  els.forEach((el, i) => {
    const text = pick(el.text, lang, storeName);
    const key = el.id;
    switch (el.type) {
      case "eyebrow":
        parts.push(
          <p key={key} className="text-xs font-medium uppercase tracking-[0.18em] opacity-75">
            {text}
          </p>,
        );
        break;
      case "heading":
        parts.push(
          bar ? (
            <p key={key} id={i === headingIdx ? p.titleId : undefined} className="font-medium">
              {text}
            </p>
          ) : (
            <h2
              key={key}
              id={i === headingIdx ? p.titleId : undefined}
              className="text-[1.75rem] leading-tight"
            >
              {text}
            </h2>
          ),
        );
        break;
      case "text":
        parts.push(
          <p key={key} className="text-[0.95rem] opacity-80">
            {text}
          </p>,
        );
        break;
      case "image":
        if (el.image_url)
          parts.push(
            <img
              key={key}
              src={el.image_url}
              alt=""
              className={
                form.type === "slide_in"
                  ? "-mx-6 mb-1 h-36 w-[calc(100%+3rem)] max-w-none rounded-t-[var(--sf-box-radius)] object-cover sm:-mx-9 sm:w-[calc(100%+4.5rem)]"
                  : "mx-auto max-h-48 rounded-[var(--sf-card-radius)] object-cover"
              }
            />,
          );
        break;
      case "divider":
        parts.push(
          <span key={key} aria-hidden className="mx-auto block h-px w-12 bg-current opacity-40" />,
        );
        break;
      case "spacer":
        parts.push(<span key={key} aria-hidden style={{ height: el.size ?? 16 }} />);
        break;
      case "countdown":
        parts.push(<Countdown key={key} endsAt={p.form.ends_at} preview={p.preview} />);
        break;
      case "email":
      case "first_name":
      case "phone":
      case "birthday": {
        const name = el.type;
        const err = fieldErrors[name];
        const node = (
          <label key={key} className={bar ? "min-w-0 flex-1" : "block text-left"}>
            <span className="sr-only">{FIELD_NAMES[name]}</span>
            <input
              name={name}
              type={FIELD_TYPES[name]}
              required={name === "email" || el.required === true}
              autoComplete={AUTOCOMPLETE[name]}
              placeholder={text || FIELD_NAMES[name]}
              aria-invalid={err ? true : undefined}
              className={`sf-field w-full ${bar ? "h-9 py-1 text-sm" : ""}`}
              readOnly={p.preview}
            />
            {err && <span className="mt-1 block text-xs text-error">{err}</span>}
          </label>
        );
        if (name === "email" && arrow) {
          fields.push(
            <div key={key} className="flex gap-2">
              <div className="min-w-0 flex-1">{node}</div>
              <button
                type="submit"
                disabled={pending}
                aria-label="Sign up"
                className="sf-button shrink-0 px-5"
              >
                →
              </button>
            </div>,
          );
        } else fields.push(node);
        break;
      }
      case "consent":
        fields.push(
          <label key={key} className="flex items-start gap-2 text-left text-xs opacity-80">
            <input
              name="consent"
              type="checkbox"
              required
              className="mt-0.5 size-4 shrink-0 accent-[var(--sf-accent)]"
            />
            <span>{text || p.consentText}</span>
          </label>,
        );
        break;
      case "button":
        if (!arrow)
          fields.push(
            <button
              key={key}
              type="submit"
              disabled={pending}
              className={`sf-button ${bar ? "h-9 shrink-0 px-4 text-sm" : "w-full"} ${
                p.form.design.layout === "colour_panel" ? "sfp-invert" : ""
              }`}
            >
              {pending ? "…" : text || "Subscribe"}
            </button>,
          );
        break;
      case "decline":
        fields.push(
          <button
            key={key}
            type="button"
            onClick={p.onClose}
            className="mx-auto text-xs underline underline-offset-4 opacity-70 hover:opacity-100"
          >
            {text || "No thanks"}
          </button>,
        );
        break;
    }
  });

  return (
    <>
      {headingIdx < 0 && (
        <h2 id={p.titleId} className="sr-only">
          Sign up
        </h2>
      )}
      {parts}
      <form
        onSubmit={submit}
        noValidate={false}
        className={
          bar ? "flex w-full max-w-md items-start gap-2 sm:w-auto" : "mt-1 flex flex-col gap-2.5"
        }
      >
        {/* Only bots fill this in. */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden
          className="absolute -left-[9999px] h-0 w-0 opacity-0"
        />
        {fields}
        {!hasConsent && !bar && (
          <p className="text-[0.7rem] leading-snug opacity-60">{p.consentText}</p>
        )}
        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}
      </form>
    </>
  );
}

function Success(p: CardProps & { result: StorefrontSignupResult; titleId: string }) {
  const { lang, storeName, result } = p;
  const els = p.form.success as El[];
  const [copied, setCopied] = useState(false);
  const bar = p.form.type === "bar";
  if (result.status === "confirm_email")
    return (
      <>
        <h2 id={p.titleId} className={bar ? "font-medium" : "text-[1.75rem] leading-tight"}>
          Check your email
        </h2>
        <p className="text-[0.95rem] opacity-80">
          We sent you a link to confirm your address
          {p.form.offer.type !== "none" ? ". Your code comes right after." : "."}
        </p>
      </>
    );
  if (result.status === "already")
    return (
      <>
        <h2 id={p.titleId} className={bar ? "font-medium" : "text-[1.75rem] leading-tight"}>
          You&apos;re already on our list
        </h2>
        <p className="text-[0.95rem] opacity-80">Thanks for being with us.</p>
      </>
    );
  const headingIdx = els.findIndex((e) => e.type === "heading");
  const code = result.code;
  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The code is on screen to copy by hand.
    }
  };
  const codeBox = code && (
    <div
      key="code"
      className={bar ? "flex items-center gap-2" : "flex flex-col items-center gap-2"}
    >
      <span className="rounded-[var(--sf-box-radius)] border border-dashed border-current px-4 py-2 font-mono text-lg tracking-[0.12em]">
        {code}
      </span>
      <button type="button" onClick={copy} className="text-xs underline underline-offset-4">
        {copied ? "Copied" : "Copy code"}
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Code copied" : ""}
      </span>
    </div>
  );
  let shownCode = false;
  return (
    <>
      {headingIdx < 0 && (
        <h2 id={p.titleId} className="sr-only">
          Signed up
        </h2>
      )}
      {els.map((el, i) => {
        const text = pick(el.text, lang, storeName);
        switch (el.type) {
          case "heading":
            return (
              <h2
                key={el.id}
                id={i === headingIdx ? p.titleId : undefined}
                className={bar ? "font-medium" : "text-[1.75rem] leading-tight"}
              >
                {text}
              </h2>
            );
          case "text":
            return (
              <p key={el.id} className="text-[0.95rem] opacity-80">
                {text}
              </p>
            );
          case "button": {
            const before = !shownCode ? codeBox : null;
            shownCode = true;
            return (
              <div key={el.id} className="flex flex-col gap-3">
                {before}
                <button
                  type="button"
                  onClick={p.onClose}
                  className={`sf-button ${bar ? "h-9 px-4 text-sm" : "w-full"} ${
                    p.form.design.layout === "colour_panel" ? "sfp-invert" : ""
                  }`}
                >
                  {text || "Continue shopping"}
                </button>
              </div>
            );
          }
          default:
            return null;
        }
      })}
      {!shownCode && codeBox}
      {code && result.code_ends_at && (
        <p className="text-xs opacity-60">
          Use it by{" "}
          {new Intl.DateTimeFormat(lang, { day: "numeric", month: "long" }).format(
            new Date(result.code_ends_at),
          )}
          .
        </p>
      )}
    </>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Days, hours, minutes and seconds to the offer's real end; the same for every shopper. */
function Countdown({ endsAt, preview }: { endsAt: string | null; preview?: boolean }) {
  const end = endsAt
    ? Date.parse(endsAt)
    : preview
      ? Date.now() + 2 * 86_400_000 + 14 * 3_600_000
      : NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (Number.isNaN(end)) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [end]);
  if (Number.isNaN(end)) return null;
  const left = Math.max(0, Math.floor((end - now) / 1000));
  const units: [number, string][] = [
    [Math.floor(left / 86_400), "Days"],
    [Math.floor((left % 86_400) / 3600), "Hours"],
    [Math.floor((left % 3600) / 60), "Min"],
    [left % 60, "Sec"],
  ];
  return (
    <div
      role="timer"
      aria-label={`Offer ends in ${units[0]![0]} days, ${units[1]![0]} hours and ${units[2]![0]} minutes`}
      className="mx-auto flex gap-2"
    >
      {units.map(([n, label]) => (
        <span
          key={label}
          aria-hidden
          className="flex w-14 flex-col items-center rounded-[var(--sf-box-radius)] border border-line py-1.5"
        >
          <span className="font-heading text-xl tabular-nums">{pad(n)}</span>
          <span className="text-[0.65rem] uppercase tracking-wider opacity-70">{label}</span>
        </span>
      ))}
    </div>
  );
}

/** The small tab that brings a closed form back. */
export function Teaser({ text, onOpen }: { text: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="sf-button fixed bottom-4 left-4 z-40 px-4 py-2 text-sm shadow-lg motion-safe:animate-[sfp-up_.3s_ease-out]"
    >
      {text}
    </button>
  );
}

export { pick as pickText };
