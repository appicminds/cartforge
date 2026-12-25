"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import {
  REVIEW_ATTRIBUTE_CHOICES_MAX,
  REVIEW_ATTRIBUTE_KIND_LABELS,
  REVIEW_ATTRIBUTE_MAX,
  REVIEW_ATTRIBUTE_PRESETS,
  REVIEW_SCALE_DEFAULT_LABELS,
  type ReviewAttributeKind,
  type ReviewAttributeView,
} from "@cartforge/types";
import { reviewAttributeLabelIssues } from "@cartforge/validation";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  Field,
  IconButton,
  Input,
  Label,
  Skeleton,
  Spinner,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useProductList } from "@/lib/products";
import { useReviewAttributeAction, useReviewAttributes } from "@/lib/reviews";
import { useDebounced } from "@/lib/use-debounced";

type Product = { id: string; title: string };

interface Draft {
  id: string | null;
  kind: ReviewAttributeKind;
  question: string;
  /** scale: five names; choice: one option per line. */
  points: string[];
  options: string;
  required: boolean;
  scope: "all" | "chosen";
  products: Product[];
}

const fromView = (a: ReviewAttributeView): Draft => ({
  id: a.id,
  kind: a.kind,
  question: a.question,
  points: a.kind === "scale" ? [...a.labels] : [...REVIEW_SCALE_DEFAULT_LABELS],
  options: a.kind === "choice" ? a.labels.join("\n") : "",
  required: a.required,
  scope: a.products.length ? "chosen" : "all",
  products: a.products,
});

const blank = (kind: ReviewAttributeKind): Draft => ({
  id: null,
  kind,
  question: "",
  points: [...REVIEW_SCALE_DEFAULT_LABELS],
  options: "",
  required: false,
  scope: "all",
  products: [],
});

const labelsOf = (d: Draft) =>
  d.kind === "scale"
    ? d.points.map((p) => p.trim())
    : d.kind === "choice"
      ? d.options
          .split("\n")
          .map((o) => o.trim())
          .filter(Boolean)
      : [];

const POINT_NAMES = ["Lowest", "Second", "Middle", "Fourth", "Highest"];

/**
 * Settings → Collecting → Extra questions (docs/APPS.md §6.11). Questions on the review
 * form beyond the stars: yes or no, a scale of five named points, or one choice. Each
 * change saves at once.
 */
export function ExtraQuestions({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const list = useReviewAttributes();
  const action = useReviewAttributeAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<ReviewAttributeView | null>(null);
  const items = list.data ?? [];
  const full = items.length >= REVIEW_ATTRIBUTE_MAX;
  const hasRecommend = items.some((a) => a.kind === "recommend");

  const run = async (
    a: Parameters<typeof action.mutateAsync>[0],
    done: string,
  ): Promise<boolean> => {
    try {
      await action.mutateAsync(a);
      toast.success(done);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save the question");
      return false;
    }
  };

  // The switch moves at once; the list catches up when the save returns.
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const enabledOf = (a: ReviewAttributeView) => flipped[a.id] ?? a.enabled;
  const toggle = async (a: ReviewAttributeView, v: boolean) => {
    setFlipped((f) => ({ ...f, [a.id]: v }));
    await run(
      { kind: "update", id: a.id, body: { enabled: v } },
      v ? "Question turned on" : "Question turned off",
    );
    setFlipped(({ [a.id]: _, ...rest }) => rest);
  };

  const move = (i: number, by: -1 | 1) => {
    const ids = items.map((a) => a.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    void run({ kind: "order", ids }, "Order saved");
  };

  const presets = REVIEW_ATTRIBUTE_PRESETS.filter(
    (p) =>
      !(p.kind === "recommend" && hasRecommend) &&
      !items.some((a) => a.question.toLowerCase() === p.question.toLowerCase()),
  );

  return (
    <Card>
      <CardHeader
        title="Extra questions"
        description="Ask more than stars on the review form. Answers show on each review, and the product page shows “% recommend” and the average of each scale."
      />
      <CardBody className="flex flex-col gap-4">
        {list.isPending ? (
          <Skeleton className="h-16" />
        ) : items.length === 0 ? (
          <p className="text-sm text-fg-muted">No extra questions yet. Start with one of these:</p>
        ) : (
          <ul
            aria-label="Extra questions"
            className="divide-y divide-border rounded-lg border border-border"
          >
            {items.map((a, i) => (
              <li
                key={a.id}
                aria-label={a.question}
                className="flex flex-wrap items-center gap-3 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-fg">{a.question}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
                    <span>{REVIEW_ATTRIBUTE_KIND_LABELS[a.kind]}</span>
                    <span aria-hidden>·</span>
                    <span>{a.required ? "Required" : "Can skip"}</span>
                    <span aria-hidden>·</span>
                    <span>
                      {a.products.length
                        ? `${a.products.length} product${a.products.length === 1 ? "" : "s"}`
                        : "All products"}
                    </span>
                    <span aria-hidden>·</span>
                    <span>
                      {a.answer_count} answer{a.answer_count === 1 ? "" : "s"}
                    </span>
                    {!a.enabled && <Badge tone="neutral">Off</Badge>}
                  </p>
                </div>
                <Toggle
                  label="Ask"
                  checked={enabledOf(a)}
                  disabled={!canEdit || action.isPending}
                  onChange={(v) => void toggle(a, v)}
                />
                <div className="flex items-center">
                  <IconButton
                    label={`Move up: ${a.question}`}
                    icon={<ArrowUp />}
                    disabled={!canEdit || i === 0 || action.isPending}
                    onClick={() => move(i, -1)}
                  />
                  <IconButton
                    label={`Move down: ${a.question}`}
                    icon={<ArrowDown />}
                    disabled={!canEdit || i === items.length - 1 || action.isPending}
                    onClick={() => move(i, 1)}
                  />
                  <IconButton
                    label={`Edit: ${a.question}`}
                    icon={<Pencil />}
                    disabled={!canEdit}
                    onClick={() => setDraft(fromView(a))}
                  />
                  <IconButton
                    label={`Delete: ${a.question}`}
                    icon={<Trash2 />}
                    disabled={!canEdit}
                    onClick={() => setRemoving(a)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        {canEdit &&
          (full ? (
            <p className="text-sm text-fg-muted">
              You&apos;re asking {REVIEW_ATTRIBUTE_MAX} questions, the most there can be.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <Button
                  key={p.key}
                  size="sm"
                  variant="secondary"
                  aria-label={`Add question: ${p.name}`}
                  onClick={() =>
                    setDraft({
                      ...blank(p.kind),
                      question: p.question,
                      points: p.kind === "scale" ? [...p.labels] : [...REVIEW_SCALE_DEFAULT_LABELS],
                    })
                  }
                >
                  <Plus aria-hidden className="size-4" />
                  {p.name}
                </Button>
              ))}
              <Button size="sm" variant="secondary" onClick={() => setDraft(blank("scale"))}>
                <Plus aria-hidden className="size-4" />
                Your own question
              </Button>
            </div>
          ))}
      </CardBody>

      {draft && (
        <QuestionDialog
          draft={draft}
          canRecommend={!hasRecommend || draft.kind === "recommend"}
          pending={action.isPending}
          onClose={() => setDraft(null)}
          onSave={async (d) => {
            const body = {
              question: d.question.trim(),
              labels: labelsOf(d),
              required: d.required,
              product_ids: d.scope === "chosen" ? d.products.map((p) => p.id) : [],
            };
            const ok = d.id
              ? await run({ kind: "update", id: d.id, body }, "Question saved")
              : await run(
                  { kind: "create", body: { ...body, kind: d.kind, enabled: true } },
                  "Question added",
                );
            if (ok) setDraft(null);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        title="Delete this question?"
        description={
          removing?.answer_count
            ? `Its answers are removed from ${removing.answer_count} review${removing.answer_count === 1 ? "" : "s"}. To keep them, turn the question off instead.`
            : "It's removed from the review form."
        }
        confirmLabel="Delete question"
        destructive
        pending={action.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing && (await run({ kind: "delete", id: removing.id }, "Question deleted")))
            setRemoving(null);
        }}
      />
    </Card>
  );
}

function QuestionDialog({
  draft: initial,
  canRecommend,
  pending,
  onClose,
  onSave,
}: {
  draft: Draft;
  canRecommend: boolean;
  pending: boolean;
  onClose: () => void;
  onSave: (d: Draft) => void;
}) {
  const [d, setD] = useState(initial);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const kindId = useId();

  const errors: Partial<Record<"question" | "labels" | "products", string>> = {};
  if (!d.question.trim()) errors.question = "Enter the question";
  const labels = labelsOf(d);
  const labelIssue =
    d.kind === "scale" && labels.some((l) => !l)
      ? "Name all five points"
      : reviewAttributeLabelIssues(d.kind, labels);
  if (labelIssue) errors.labels = labelIssue;
  else if (d.kind === "choice" && labels.length > REVIEW_ATTRIBUTE_CHOICES_MAX)
    errors.labels = `Up to ${REVIEW_ATTRIBUTE_CHOICES_MAX} options`;
  if (d.scope === "chosen" && !d.products.length) errors.products = "Choose at least one product";
  const shown = tried ? errors : {};

  const save = () => {
    setTried(true);
    if (Object.keys(errors).length) return;
    onSave(d);
  };

  return (
    <Dialog
      open
      onClose={() => !pending && onClose()}
      title={d.id ? "Edit question" : "Add a question"}
      className="w-[min(34rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={save} loading={pending}>
            {d.id ? "Save question" : "Add question"}
          </Button>
        </>
      }
    >
      <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
        {d.id ? (
          <p className="text-sm text-fg-muted">
            Answer type: {REVIEW_ATTRIBUTE_KIND_LABELS[d.kind]}
          </p>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend id={kindId} className="mb-1 text-sm font-medium text-fg">
              Answer type
            </legend>
            {(["scale", "choice", "recommend"] as const)
              .filter((k) => k !== "recommend" || canRecommend)
              .map((k) => (
                <label key={k} className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="question-kind"
                    checked={d.kind === k}
                    onChange={() => set("kind", k)}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span>
                    <span className="font-medium">{REVIEW_ATTRIBUTE_KIND_LABELS[k]}</span>
                    <span className="block text-xs text-fg-muted">
                      {k === "scale"
                        ? "Five points with a name each, like Runs small … True to size … Runs big. Shows as a bar with the average."
                        : k === "choice"
                          ? "Customers pick one option, like Who is it for? Me, A gift."
                          : "Would you recommend it? Shows as “80% recommend”."}
                    </span>
                  </span>
                </label>
              ))}
          </fieldset>
        )}

        <Field label="Question" error={shown.question}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              maxLength={120}
              value={d.question}
              placeholder={
                d.kind === "recommend" ? "Would you recommend this product?" : "How does it fit?"
              }
              onChange={(e) => set("question", e.target.value)}
            />
          )}
        </Field>

        {d.kind === "scale" && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-fg">The five points</legend>
            {d.points.map((p, i) => (
              <Field key={i} label={POINT_NAMES[i]!}>
                {({ id }) => (
                  <Input
                    id={id}
                    maxLength={40}
                    value={p}
                    onChange={(e) =>
                      set(
                        "points",
                        d.points.map((x, j) => (j === i ? e.target.value : x)),
                      )
                    }
                  />
                )}
              </Field>
            ))}
            {shown.labels && (
              <p role="alert" className="text-xs text-danger">
                {shown.labels}
              </p>
            )}
          </fieldset>
        )}

        {d.kind === "choice" && (
          <Field
            label="Options"
            hint={`One per line, 2 to ${REVIEW_ATTRIBUTE_CHOICES_MAX}. Changing an option later doesn't change earlier answers.`}
            error={shown.labels}
          >
            {({ id, describedBy, invalid }) => (
              <Textarea
                id={id}
                rows={4}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                value={d.options}
                placeholder={"Me\nA gift"}
                onChange={(e) => set("options", e.target.value)}
              />
            )}
          </Field>
        )}

        <Toggle
          label="Customers must answer"
          description="Otherwise they can skip it."
          checked={d.required}
          onChange={(v) => set("required", v)}
        />

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-fg">Ask about</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="question-scope"
              checked={d.scope === "all"}
              onChange={() => set("scope", "all")}
              className="size-4 accent-primary"
            />
            All products
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="question-scope"
              checked={d.scope === "chosen"}
              onChange={() => set("scope", "chosen")}
              className="size-4 accent-primary"
            />
            Chosen products
          </label>
          {d.scope === "chosen" && (
            <ProductsPicker
              value={d.products}
              onChange={(v) => set("products", v)}
              error={shown.products}
            />
          )}
        </fieldset>
      </div>
    </Dialog>
  );
}

/** Search the catalog and tick products; the chosen ones list above the search. */
function ProductsPicker({
  value,
  onChange,
  error,
}: {
  value: Product[];
  onChange: (v: Product[]) => void;
  error?: string;
}) {
  const [q, setQ] = useState("");
  const debounced = useDebounced(q.trim(), 250);
  const list = useProductList({
    q: debounced || undefined,
    sort: "title",
    order: "asc",
    page: 1,
    page_size: 6,
  });
  const labelId = useId();
  const errorId = useId();
  const chosen = new Set(value.map((p) => p.id));

  return (
    <div className="flex flex-col gap-2 pl-6">
      {value.length > 0 && (
        <ul aria-label="Chosen products" className="flex flex-wrap gap-2">
          {value.map((p) => (
            <li
              key={p.id}
              className="flex items-center gap-1 rounded-full border border-border py-0.5 pl-3 pr-1 text-sm"
            >
              {p.title}
              <IconButton
                label={`Remove ${p.title}`}
                icon={<X />}
                className="size-6"
                onClick={() => onChange(value.filter((x) => x.id !== p.id))}
              />
            </li>
          ))}
        </ul>
      )}
      <Label id={labelId}>Find products</Label>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
        />
        <Input
          type="search"
          aria-labelledby={labelId}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error) || undefined}
          placeholder="Search products"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="pl-8"
        />
      </div>
      <div
        role="group"
        aria-labelledby={labelId}
        className="max-h-48 overflow-y-auto rounded-lg border border-border"
      >
        {list.isPending ? (
          <div className="flex justify-center p-4">
            <Spinner />
          </div>
        ) : !list.data?.data.length ? (
          <p className="p-3 text-sm text-fg-muted">No products match “{debounced}”.</p>
        ) : (
          list.data.data.map((p) => (
            <label
              key={p.id}
              className="flex cursor-pointer items-center gap-3 border-b border-border p-2 text-sm last:border-b-0 hover:bg-surface-hover has-[:focus-visible]:bg-surface-hover"
            >
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={chosen.has(p.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...value, { id: p.id, title: p.title }]
                      : value.filter((x) => x.id !== p.id),
                  )
                }
              />
              <span className="min-w-0 flex-1 truncate">{p.title}</span>
            </label>
          ))
        )}
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
