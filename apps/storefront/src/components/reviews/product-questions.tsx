"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import type { ReviewFormMode } from "@cartforge/types";
import {
  askQuestion,
  loadQuestions,
  questionFormAccess,
  type LoadedQuestions,
} from "@/app/actions/questions";
import { FieldError } from "@/components/checkout/fields";
import type { ReviewDateFormat } from "@cartforge/types";
import { reviewDateFormatter } from "@/lib/review-date";

type Stage = "closed" | "sign-in" | "open" | "done";

/** Product reviews → Questions: the store's answers, and "Ask a question". */
export function ProductQuestions({
  handle,
  initial,
  form,
  pageSize,
  storeName,
  locale,
  dateFormat,
}: {
  handle: string;
  initial: LoadedQuestions;
  form: ReviewFormMode;
  pageSize: number;
  storeName: string;
  locale: string;
  /** Settings → Look: "12 Mar 2026" or "3 days ago". */
  dateFormat?: ReviewDateFormat;
}) {
  const [items, setItems] = useState(initial.data);
  const [meta, setMeta] = useState(initial.meta);
  const [failed, setFailed] = useState(false);
  const [loading, start] = useTransition();
  const showDate = reviewDateFormatter(locale, dateFormat);

  const more = () =>
    start(async () => {
      const r = await loadQuestions({ handle, page: meta.page + 1, page_size: pageSize }).catch(
        () => null,
      );
      if (!r) return setFailed(true);
      setFailed(false);
      setItems((cur) => [...cur, ...r.data.filter((q) => !cur.some((c) => c.id === q.id))]);
      setMeta(r.meta);
    });

  return (
    <div className="flex flex-col gap-8">
      {form !== "off" && <AskQuestion handle={handle} mode={form} />}
      {items.length === 0 ? (
        <p className="text-muted">No questions yet.{form !== "off" ? " Ask the first one." : ""}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line" aria-label="Questions and answers">
          {items.map((q) => (
            <li key={q.id} className="py-6 first:pt-0">
              <p className="font-semibold">
                <span className="sr-only">Question: </span>
                {q.body}
              </p>
              <p className="mt-1 text-sm text-muted">
                {q.asker_name} ·{" "}
                <time dateTime={q.created_at} suppressHydrationWarning>
                  {showDate(q.created_at)}
                </time>
              </p>
              <div className="mt-3 border-l-2 border-line pl-4">
                <p className="text-sm font-semibold">Answered by {storeName}</p>
                <p className="mt-1 whitespace-pre-line">{q.answer}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {meta.page < meta.total_pages && (
        <div>
          <button
            type="button"
            className="sf-button"
            data-variant="outline"
            onClick={more}
            disabled={loading}
            aria-busy={loading}
          >
            Show more questions
          </button>
          {failed && (
            <p role="alert" className="mt-2 text-sm text-sale">
              We couldn&apos;t load more questions. Please try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function AskQuestion({ handle, mode }: { handle: string; mode: ReviewFormMode }) {
  const id = useId();
  const [stage, setStage] = useState<Stage>("closed");
  const [signedIn, setSignedIn] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [checking, check] = useTransition();
  const [sending, send] = useTransition();
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const loginHref = `/account/login?next=${encodeURIComponent(`/products/${handle}#questions`)}`;

  useEffect(() => {
    if (stage !== "closed") panel.current?.focus();
  }, [stage]);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  const open = () =>
    check(async () => {
      const { signed_in } = await questionFormAccess();
      setSignedIn(signed_in);
      setStage(mode === "customers" && !signed_in ? "sign-in" : "open");
    });
  const close = () => {
    setStage("closed");
    setErrors({});
    setMessage("");
    button.current?.focus();
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    send(async () => {
      const r = await askQuestion(handle, fd);
      if (r.ok) {
        setStage("done");
        return;
      }
      if (r.sign_in) {
        setStage("sign-in");
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
    });
  };

  const err = (k: string) => errors[k];
  const field = (k: string) => ({
    id: `${id}-${k}`,
    name: k,
    "aria-invalid": err(k) ? true : undefined,
    "aria-describedby": err(k) ? `${id}-${k}-err` : undefined,
    className: `sf-field w-full ${err(k) ? "border-sale" : ""}`,
  });

  if (stage === "closed")
    return (
      <div>
        <button
          ref={button}
          type="button"
          className="sf-button"
          onClick={open}
          disabled={checking}
          aria-busy={checking}
        >
          Ask a question
        </button>
      </div>
    );

  return (
    <div
      ref={panel}
      tabIndex={-1}
      role="region"
      aria-label="Ask a question"
      className="rounded-[var(--sf-card-radius)] border border-line p-6 outline-none"
    >
      {stage === "sign-in" && (
        <>
          <h3 className="text-lg font-semibold">Sign in to ask a question</h3>
          <p className="mt-1 text-muted">Questions on this store are asked by its customers.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href={loginHref} className="sf-button">
              Sign in
            </Link>
            <button type="button" className="sf-button" data-variant="outline" onClick={close}>
              Cancel
            </button>
          </div>
        </>
      )}

      {stage === "done" && (
        <p role="status" className="font-semibold">
          Thank you! We have received your question. You&apos;ll get an email with the answer.
        </p>
      )}

      {stage === "open" && (
        <>
          <h3 className="text-lg font-semibold">Ask a question</h3>
          <form onSubmit={submit} noValidate className="relative mt-4 flex flex-col gap-4">
            {message && (
              <p
                ref={messageRef}
                tabIndex={-1}
                role="alert"
                className="rounded-[var(--sf-box-radius)] border border-sale p-3 text-sm text-sale"
              >
                {message}
              </p>
            )}
            <div>
              <label htmlFor={`${id}-body`} className="mb-1 block text-sm">
                Your question
              </label>
              <textarea {...field("body")} rows={3} maxLength={1000} required />
              <FieldError id={`${id}-body-err`} message={err("body")} />
            </div>
            <div>
              <label htmlFor={`${id}-asker_name`} className="mb-1 block text-sm">
                Name shown with your question
              </label>
              <input {...field("asker_name")} maxLength={80} required autoComplete="given-name" />
              <FieldError id={`${id}-asker_name-err`} message={err("asker_name")} />
            </div>
            {!signedIn && (
              <div>
                <label htmlFor={`${id}-asker_email`} className="mb-1 block text-sm">
                  Email
                </label>
                <input
                  {...field("asker_email")}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                  aria-describedby={`${id}-asker_email-hint${err("asker_email") ? ` ${id}-asker_email-err` : ""}`}
                />
                <p id={`${id}-asker_email-hint`} className="mt-1 text-sm text-muted">
                  We&apos;ll email you the answer. Your email address won&apos;t be published.
                </p>
                <FieldError id={`${id}-asker_email-err`} message={err("asker_email")} />
              </div>
            )}
            {/* Left empty by people; filled in by form-filling bots. */}
            <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label htmlFor={`${id}-website`}>Website</label>
              <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" />
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="submit" className="sf-button" disabled={sending} aria-busy={sending}>
                Send question
              </button>
              <button type="button" className="sf-button" data-variant="outline" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
