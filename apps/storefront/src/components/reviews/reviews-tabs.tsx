"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

const TABS = ["reviews", "questions"] as const;
type Tab = (typeof TABS)[number];

/**
 * "Reviews (N)" and "Questions (M)" in Product reviews. A link to #questions (the answer
 * email has one) opens the Questions tab.
 */
export function ReviewsTabs({
  reviewsLabel,
  questionsLabel,
  reviews,
  questions,
}: {
  reviewsLabel: string;
  questionsLabel: string;
  reviews: ReactNode;
  questions: ReactNode;
}) {
  const id = useId();
  const [tab, setTab] = useState<Tab>("reviews");
  const buttons = useRef<Record<Tab, HTMLButtonElement | null>>({ reviews: null, questions: null });

  useEffect(() => {
    const fromHash = () => {
      if (window.location.hash !== "#questions") return;
      setTab("questions");
      document.getElementById("reviews")?.scrollIntoView();
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  const onKey = (e: KeyboardEvent) => {
    const i = TABS.indexOf(tab);
    const next =
      e.key === "ArrowRight"
        ? TABS[(i + 1) % TABS.length]
        : e.key === "ArrowLeft"
          ? TABS[(i + TABS.length - 1) % TABS.length]
          : e.key === "Home"
            ? TABS[0]
            : e.key === "End"
              ? TABS[TABS.length - 1]
              : null;
    if (!next) return;
    e.preventDefault();
    setTab(next);
    buttons.current[next]?.focus();
  };

  const labels: Record<Tab, string> = { reviews: reviewsLabel, questions: questionsLabel };
  return (
    <div>
      <div
        role="tablist"
        aria-label="Reviews and questions"
        className="mb-8 flex gap-6 border-b border-line"
        onKeyDown={onKey}
      >
        {TABS.map((t) => (
          <button
            key={t}
            ref={(el) => {
              buttons.current[t] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-${t}-tab`}
            aria-controls={`${id}-${t}`}
            aria-selected={tab === t}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 pb-3 font-semibold ${
              tab === t ? "border-current" : "border-transparent text-muted hover:text-current"
            }`}
          >
            {labels[t]}
          </button>
        ))}
      </div>
      {TABS.map((t) => (
        <div
          key={t}
          role="tabpanel"
          id={`${id}-${t}`}
          aria-labelledby={`${id}-${t}-tab`}
          hidden={tab !== t}
          tabIndex={0}
          className="outline-none"
        >
          {t === "reviews" ? reviews : questions}
        </div>
      ))}
    </div>
  );
}
