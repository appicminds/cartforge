"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  REVIEW_HIGHLIGHT_MAX_LENGTH,
  REVIEW_HIGHLIGHT_MIN_LENGTH,
  type ReviewView,
} from "@cartforge/types";
import { Button, Dialog, useToast } from "@cartforge/ui";
import { useReviewHighlightAction } from "@/lib/reviews";

/** The review's text in sentences (spaces and line breaks tidied, as the API compares them). */
export function sentencesOf(text: string): string[] {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return [];
  const out =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(flat)].map((s) =>
          s.segment.trim(),
        )
      : (flat.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? []).map((s) => s.trim());
  return out.filter(Boolean);
}

/** "Add highlight": pick a sentence of the review; it shows in the Review highlights block. */
export function AddHighlightDialog({
  review,
  open,
  onClose,
}: {
  review: ReviewView;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const action = useReviewHighlightAction();
  const id = useId();
  const sentences = useMemo(() => sentencesOf(review.body), [review.body]);
  const taken = new Set(review.highlights.map((h) => h.text));
  const usable = (t: string) =>
    t.length >= REVIEW_HIGHLIGHT_MIN_LENGTH &&
    t.length <= REVIEW_HIGHLIGHT_MAX_LENGTH &&
    !taken.has(t);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (open) setPicked(null);
  }, [open]);
  const text = picked === null ? "" : sentences[picked]!;

  const save = async () => {
    try {
      await action.mutateAsync({ kind: "add", review_id: review.id, text });
      toast.success("Highlight added");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add the highlight");
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add highlight"
      description="Pick a sentence. It shows next to the buy button on the product page."
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={action.isPending}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!text} loading={action.isPending}>
            Add highlight
          </Button>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-fg">Sentence</legend>
        {sentences.map((s, i) => {
          const ok = usable(s);
          return (
            <label
              key={i}
              className={`flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 text-sm ${
                picked === i ? "border-primary bg-primary-subtle/40" : "border-border"
              } ${ok ? "" : "cursor-not-allowed opacity-60"}`}
            >
              <input
                type="radio"
                name={`${id}-sentence`}
                className="mt-0.5 size-4 accent-primary"
                checked={picked === i}
                disabled={!ok}
                onChange={() => setPicked(i)}
              />
              <span>
                {s}
                {!ok && (
                  <span className="mt-0.5 block text-xs text-fg-muted">
                    {taken.has(s)
                      ? "Already a highlight"
                      : s.length < REVIEW_HIGHLIGHT_MIN_LENGTH
                        ? "Too short"
                        : "Too long"}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      {text && (
        <figure className="mt-3 rounded-md bg-surface-sunken px-3 py-2" aria-label="Preview">
          <blockquote className="text-sm text-fg">“{text}”</blockquote>
          <figcaption className="mt-1 text-xs text-fg-muted">{review.author_name}</figcaption>
        </figure>
      )}
    </Dialog>
  );
}
