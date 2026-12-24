import type { ReviewAnswer, ReviewAttributeSummary } from "@cartforge/types";

/** The name of the point nearest a scale's average: "True to size". */
const nearest = (labels: string[], value: number) =>
  labels[Math.min(4, Math.max(0, Math.round(value) - 1))] ?? "";

/**
 * Above the list: "67% would recommend this product" and a bar per scale question,
 * marked where the average lies, with the end points' names under it.
 */
export function AnswersSummary({ attributes }: { attributes: ReviewAttributeSummary[] }) {
  if (!attributes.length) return null;
  return (
    <div className="flex flex-col gap-4 border-t border-line pt-4">
      {attributes.map((a) =>
        a.kind === "recommend" ? (
          <p key={a.question_id} className="text-sm">
            <span className="font-heading text-2xl">{a.value}%</span>{" "}
            <span>would recommend this product</span>
            <span className="block text-xs text-muted">
              From {a.count} {a.count === 1 ? "answer" : "answers"}
            </span>
          </p>
        ) : (
          <div key={a.question_id} className="text-sm">
            <p className="flex justify-between gap-2">
              <span className="font-semibold">{a.question}</span>
              <span className="text-muted">{nearest(a.labels, a.value)}</span>
            </p>
            <div
              role="img"
              aria-label={`${a.question} On average: ${nearest(a.labels, a.value)}, ${a.value} on a scale from ${a.labels[0]} (1) to ${a.labels[4]} (5), from ${a.count} ${a.count === 1 ? "answer" : "answers"}.`}
              className="relative mt-2 h-2 rounded-full bg-line"
            >
              {[1, 2, 3].map((t) => (
                <span
                  key={t}
                  aria-hidden
                  className="absolute top-0 h-2 w-px bg-bg"
                  style={{ left: `${t * 25}%` }}
                />
              ))}
              <span
                aria-hidden
                className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg bg-accent"
                style={{ left: `${((a.value - 1) / 4) * 100}%` }}
              />
            </div>
            <p aria-hidden className="mt-1 flex justify-between text-xs text-muted">
              <span>{a.labels[0]}</span>
              <span>{a.labels[4]}</span>
            </p>
          </div>
        ),
      )}
    </div>
  );
}

/** Under a review: "Recommends this product", then "How does it fit? True to size". */
export function ReviewAnswers({ answers }: { answers: ReviewAnswer[] }) {
  if (!answers.length) return null;
  const rec = answers.find((a) => a.kind === "recommend");
  const rest = answers.filter((a) => a.kind !== "recommend");
  return (
    <div className="flex flex-col gap-1 text-sm">
      {rec && (
        <p className="inline-flex items-center gap-1.5">
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            {rec.value ? <path d="M20 6L9 17l-5-5" /> : <path d="M6 6l12 12M18 6L6 18" />}
          </svg>
          {rec.value ? "Recommends this product" : "Doesn't recommend this product"}
        </p>
      )}
      {rest.length > 0 && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1">
          {rest.map((a) => (
            <div key={a.question_id} className="flex gap-1">
              <dt className="text-muted">{a.question}</dt>
              <dd className="font-semibold">{a.text}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
