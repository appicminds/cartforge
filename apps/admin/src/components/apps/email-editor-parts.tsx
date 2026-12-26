"use client";

import { useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { Button, cn, Field, Input, Skeleton, Textarea } from "@cartforge/ui";

/**
 * The parts every app's email editor is built from (Reviews → Settings → Emails,
 * Wishlist → Emails), so they look and work the same: the four word fields with
 * "Insert" placeholders, and the preview in the store's look.
 */

/** The words a merchant can change in an app's email. */
export interface EmailWords {
  subject: string;
  heading: string;
  body: string;
  button: string;
}

export const EMAIL_WORD_LIMITS: Record<keyof EmailWords, number> = {
  subject: 150,
  heading: 120,
  body: 2000,
  button: 40,
};

export const EMAIL_WORD_KEYS = Object.keys(EMAIL_WORD_LIMITS) as (keyof EmailWords)[];

/** Empty or too-long fields, by name. */
export function emailWordErrors(words: EmailWords): Partial<Record<keyof EmailWords, string>> {
  const errors: Partial<Record<keyof EmailWords, string>> = {};
  for (const k of EMAIL_WORD_KEYS) {
    if (!words[k].trim()) errors[k] = "Can't be empty";
    else if (words[k].length > EMAIL_WORD_LIMITS[k])
      errors[k] = `Up to ${EMAIL_WORD_LIMITS[k]} characters`;
  }
  return errors;
}

/** Subject, Heading, Text and Button, then chips that insert a {placeholder} where you type. */
export function EmailWordsFields({
  words,
  onChange,
  placeholders,
  bodyRows = 6,
}: {
  words: EmailWords;
  onChange: (words: EmailWords) => void;
  placeholders: { key: string; label: string }[];
  bodyRows?: number;
}) {
  const errors = emailWordErrors(words);
  // Placeholders go into the field last typed in.
  const refs = useRef<Partial<Record<keyof EmailWords, HTMLInputElement | HTMLTextAreaElement>>>(
    {},
  );
  const last = useRef<keyof EmailWords>("body");
  const insert = (name: string) => {
    const k = last.current;
    const el = refs.current[k];
    const v = words[k];
    const at = el?.selectionStart ?? v.length;
    const end = el?.selectionEnd ?? at;
    const token = `{${name}}`;
    onChange({ ...words, [k]: v.slice(0, at) + token + v.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };

  const field = (k: keyof EmailWords, label: string, long = false) => (
    <Field label={label} error={errors[k]}>
      {({ id, describedBy }) =>
        long ? (
          <Textarea
            id={id}
            ref={(el) => void (refs.current[k] = el ?? undefined)}
            aria-describedby={describedBy}
            rows={bodyRows}
            value={words[k]}
            invalid={Boolean(errors[k])}
            onFocus={() => (last.current = k)}
            onChange={(e) => onChange({ ...words, [k]: e.target.value })}
          />
        ) : (
          <Input
            id={id}
            ref={(el) => void (refs.current[k] = el ?? undefined)}
            aria-describedby={describedBy}
            value={words[k]}
            invalid={Boolean(errors[k])}
            onFocus={() => (last.current = k)}
            onChange={(e) => onChange({ ...words, [k]: e.target.value })}
          />
        )
      }
    </Field>
  );

  return (
    <>
      {field("subject", "Subject")}
      {field("heading", "Heading")}
      {field("body", "Text", true)}
      {field("button", "Button")}
      <div>
        <p className="mb-1.5 text-sm font-medium text-fg">Insert</p>
        <div className="flex flex-wrap gap-1.5">
          {placeholders.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => insert(p.key)}
              title={`Adds {${p.key}}`}
              className="rounded-full border border-border px-2.5 py-1 text-xs text-fg hover:bg-surface-sunken"
            >
              <span className="sr-only">Insert </span>
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** The email as the customer gets it: subject line, desktop or mobile width, and a note. */
export function EmailPreview({
  name,
  subject,
  html,
  error,
  note,
  label,
}: {
  /** The email's name, for the frame's title. */
  name: string;
  subject?: string;
  html?: string;
  error?: string;
  /** Says the content is a sample. */
  note: string;
  /** A heading above the preview. */
  label?: string;
}) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  return (
    <section aria-label="Preview" className="flex min-w-0 flex-col gap-3">
      {label && <p className="text-sm font-medium text-fg-muted">{label}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm text-fg">
          <span className="text-fg-muted">Subject: </span>
          <span data-testid="preview-subject">{subject ?? "…"}</span>
        </p>
        <div role="group" aria-label="Preview size" className="flex gap-1">
          {(
            [
              ["desktop", Monitor, "Desktop"],
              ["mobile", Smartphone, "Mobile"],
            ] as const
          ).map(([k, Icon, text]) => (
            <Button
              key={k}
              size="sm"
              variant={device === k ? "secondary" : "ghost"}
              aria-pressed={device === k}
              onClick={() => setDevice(k)}
            >
              <Icon aria-hidden className="size-4" />
              {text}
            </Button>
          ))}
        </div>
      </div>
      <div className="rounded-xl border border-border bg-surface-sunken p-3">
        {html !== undefined ? (
          <iframe
            title={`Preview of the ${name} email`}
            sandbox=""
            srcDoc={html}
            className={cn(
              "mx-auto block h-[640px] rounded-lg border-0 bg-white transition-[width]",
              device === "mobile" ? "w-[375px] max-w-full" : "w-full",
            )}
          />
        ) : error ? (
          <p className="p-6 text-sm text-danger">{error}</p>
        ) : (
          <Skeleton className="h-[640px] w-full" />
        )}
      </div>
      <p className="text-xs text-fg-muted">{note}</p>
    </section>
  );
}
