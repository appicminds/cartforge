"use client";

import { useEffect, useId, useState, useTransition } from "react";
import {
  REVIEW_REPORT_REASONS,
  REVIEW_REPORT_REASON_LABELS,
  type ReviewReportReason,
} from "@cartforge/types";
import { markHelpful, reportReview } from "@/app/actions/reviews";

/** Reviews this browser already voted for or reported (so the buttons stay pressed). */
const remembered = (key: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(-200) : [];
  } catch {
    return [];
  }
};
const remember = (key: string, id: string) => {
  try {
    localStorage.setItem(key, JSON.stringify([...remembered(key).filter((x) => x !== id), id]));
  } catch {
    // Private mode: the button just won't stay pressed after a reload.
  }
};

const VOTED = "sf-review-helpful";
const REPORTED = "sf-review-reported";

/** "N people found this helpful", Helpful, and Report with a reason. */
export function ReviewActions({ id, helpful }: { id: string; helpful: number }) {
  const [count, setCount] = useState(helpful);
  const [voted, setVoted] = useState(false);
  const [reported, setReported] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<ReviewReportReason>("spam");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const name = useId();

  useEffect(() => {
    setVoted(remembered(VOTED).includes(id));
    setReported(remembered(REPORTED).includes(id));
  }, [id]);

  const vote = () =>
    start(async () => {
      const n = await markHelpful(id);
      if (n === null) return setMessage("That didn't work. Please try again.");
      setCount(n);
      setVoted(true);
      setMessage("");
      remember(VOTED, id);
    });

  const report = () =>
    start(async () => {
      if (!(await reportReview(id, reason)))
        return setMessage("That didn't work. Please try again.");
      setReported(true);
      setAsking(false);
      setMessage("Thanks, we'll look into this review.");
      remember(REPORTED, id);
    });

  return (
    <div className="mt-1 flex flex-col gap-2 text-xs text-muted">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {count > 0 && (
          <span>
            {count} {count === 1 ? "person" : "people"} found this helpful
          </span>
        )}
        <button
          type="button"
          className="sf-link"
          aria-pressed={voted}
          disabled={voted || pending}
          onClick={vote}
        >
          {voted ? "You found this helpful" : "Helpful"}
        </button>
        {reported ? (
          <span>Reported</span>
        ) : (
          <button
            type="button"
            className="sf-link"
            aria-expanded={asking}
            disabled={pending}
            onClick={() => setAsking((a) => !a)}
          >
            Report
          </button>
        )}
      </div>
      {asking && !reported && (
        <fieldset className="flex flex-col gap-2 rounded-[var(--sf-card-radius)] border border-line p-3 text-sm text-ink">
          <legend className="px-1 font-semibold">Why are you reporting this review?</legend>
          {REVIEW_REPORT_REASONS.map((r) => (
            <label key={r} className="flex items-center gap-2">
              <input
                type="radio"
                name={name}
                value={r}
                checked={reason === r}
                onChange={() => setReason(r)}
              />
              {REVIEW_REPORT_REASON_LABELS[r]}
            </label>
          ))}
          <div className="flex gap-2">
            <button type="button" className="sf-button" disabled={pending} onClick={report}>
              {pending ? "Sending…" : "Send report"}
            </button>
            <button
              type="button"
              className="sf-button"
              data-variant="outline"
              onClick={() => setAsking(false)}
            >
              Cancel
            </button>
          </div>
        </fieldset>
      )}
      <p aria-live="polite" className="empty:hidden">
        {message}
      </p>
    </div>
  );
}
