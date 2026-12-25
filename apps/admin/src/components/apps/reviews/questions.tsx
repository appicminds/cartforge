"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  MessageCircleQuestion,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  PERMISSIONS,
  type ProductListItem,
  type QuestionStatus,
  type QuestionView,
} from "@cartforge/types";
import type { QuestionUpdateInput } from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Input,
  Menu,
  Pagination,
  Skeleton,
  Tabs,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useQuestion, useQuestionAction, useQuestions } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { useDebounced } from "@/lib/use-debounced";
import { ProductPicker } from "./add-review-dialog";
import { OutsideList, timeAgo } from "./review-card";

type Tab = QuestionStatus | "all";
const TAB_ORDER: Tab[] = ["pending", "answered", "hidden", "all"];
const TAB_LABEL: Record<Tab, string> = {
  pending: "Pending",
  answered: "Answered",
  hidden: "Hidden",
  all: "All",
};
const STATUS_BADGE = {
  pending: { tone: "warning", label: "Not answered" },
  answered: { tone: "success", label: "Answered" },
  hidden: { tone: "neutral", label: "Hidden" },
} as const;
const PAGE_SIZES = [10, 25, 50];
const EMPTY_TITLE: Record<Tab, string> = {
  pending: "No questions waiting for an answer",
  answered: "No answered questions",
  hidden: "No hidden questions",
  all: "No questions",
};

/** Apps → Reviews → Questions: shoppers' questions and the store's answers. */
export function QuestionsList() {
  const { can } = useSession();
  const canModerate = can(PERMISSIONS.REVIEWS_MODERATE);
  const [tab, setTab] = useState<Tab>("pending");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [adding, setAdding] = useState(false);
  const list = useQuestions({ status: tab, page, page_size: pageSize, q: q || undefined });
  const rows = list.data?.data ?? [];
  const counts = list.data?.counts;
  const total = counts ? counts.pending + counts.answered + counts.hidden : undefined;

  const viewKey = JSON.stringify([tab, q, pageSize]);
  useEffect(() => setPage(1), [viewKey]);

  const tabs = useMemo(
    () =>
      TAB_ORDER.map((t) => {
        const n = t === "all" ? total : counts?.[t];
        return { value: t, label: n === undefined ? TAB_LABEL[t] : `${TAB_LABEL[t]} (${n})` };
      }),
    [counts, total],
  );

  if (total === 0 && !q) {
    return (
      <>
        <Card>
          <EmptyState
            icon={<MessageCircleQuestion />}
            title="No questions yet"
            description="When shoppers ask about a product, their questions show here. Answer one and it appears on the product page, and the shopper gets your answer by email. You can also add questions you're often asked."
            action={
              canModerate && (
                <Button onClick={() => setAdding(true)}>
                  <Plus aria-hidden />
                  Add question
                </Button>
              )
            }
          />
        </Card>
        <AddQuestionDialog open={adding} onClose={() => setAdding(false)} />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-fg">Questions</h2>
        {canModerate && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add question
          </Button>
        )}
      </div>

      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-2">
          <Tabs
            label="Question status"
            controls="questions-panel"
            items={tabs}
            value={tab}
            onChange={setTab}
          />
          <div className="relative" role="search">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            />
            <Input
              type="search"
              aria-label="Search questions"
              placeholder="Search by question, answer, name, email or product"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
        </div>

        <div
          id="questions-panel"
          aria-busy={list.isFetching || undefined}
          className={list.isPlaceholderData ? "opacity-60" : undefined}
        >
          {list.isPending ? (
            <div className="space-y-4 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : list.isError ? (
            <div className="p-4">
              <Alert
                tone="danger"
                title="Couldn't load questions"
                action={
                  <Button size="sm" variant="secondary" onClick={() => void list.refetch()}>
                    Try again
                  </Button>
                }
              >
                {list.error.message}
              </Alert>
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<Search />}
              title={q ? "No questions match" : EMPTY_TITLE[tab]}
              description={
                q
                  ? "Try a different search."
                  : tab === "pending"
                    ? "You're all caught up."
                    : undefined
              }
              action={
                q && (
                  <Button variant="secondary" onClick={() => setSearch("")}>
                    Clear search
                  </Button>
                )
              }
            />
          ) : (
            <div className="divide-y divide-border">
              {rows.map((r) => (
                <QuestionCard key={r.id} question={r} canModerate={canModerate} />
              ))}
            </div>
          )}

          {list.data && list.data.meta.total > 0 && (
            <Pagination
              className="border-t border-border p-4"
              page={list.data.meta.page}
              pageSize={list.data.meta.page_size}
              total={list.data.meta.total}
              totalPages={list.data.meta.total_pages}
              pageSizes={PAGE_SIZES}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          )}
        </div>
      </Card>
      <AddQuestionDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

/** One question, opened from the new-question email. */
export function SingleQuestion({ id }: { id: string }) {
  const { can } = useSession();
  const q = useQuestion(id);
  return (
    <div className="space-y-4">
      <Link
        href="/admin/apps/reviews/questions"
        className="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeft aria-hidden className="size-4" />
        All questions
      </Link>
      {q.isError ? (
        <Alert tone="danger" title="Couldn't open this question">
          {q.error instanceof ApiError && q.error.status === 404
            ? "It may have been deleted."
            : q.error.message}
        </Alert>
      ) : !q.data ? (
        <Skeleton className="h-40" />
      ) : (
        <Card>
          <QuestionCard
            question={q.data}
            canModerate={can(PERMISSIONS.REVIEWS_MODERATE)}
            startAnswering
          />
        </Card>
      )}
    </div>
  );
}

export function QuestionCard({
  question,
  canModerate,
  startAnswering = false,
}: {
  question: QuestionView;
  canModerate: boolean;
  startAnswering?: boolean;
}) {
  const toast = useToast();
  const action = useQuestionAction();
  const [answering, setAnswering] = useState(
    startAnswering && canModerate && question.status === "pending",
  );
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const q = question;

  const run = async (body: QuestionUpdateInput, done: string) => {
    try {
      const r = await action.mutateAsync({ kind: "update", id: q.id, body });
      toast.success(
        done === "answer"
          ? r?.answer_emailed && !q.answer_emailed
            ? `Answer published. ${q.asker_name} will get it by email.`
            : "Answer published"
          : done,
      );
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the question");
      return false;
    }
  };

  return (
    <article aria-label={`Question from ${q.asker_name}`} className="space-y-3 p-4">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-fg">{q.asker_name}</span>
            <Badge tone={STATUS_BADGE[q.status].tone}>{STATUS_BADGE[q.status].label}</Badge>
            {q.added_by_store && <Badge tone="neutral">Added by the store</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-fg-subtle">
            <time dateTime={q.created_at} title={new Date(q.created_at).toLocaleString()}>
              {timeAgo(q.created_at)}
            </time>
            {q.asker_email && <> · {q.asker_email}</>} · about{" "}
            <Link
              href={`/admin/products/${q.product.id}`}
              className="text-primary underline underline-offset-2"
            >
              {q.product.title}
            </Link>
          </p>
        </div>
        {canModerate && (
          <div className="flex items-center gap-1">
            {q.status === "hidden" ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={action.isPending}
                onClick={() =>
                  void run(
                    { visibility: "shown" },
                    q.answer ? "Question shown on the product page" : "Question moved back",
                  )
                }
              >
                <Eye aria-hidden />
                Show
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={action.isPending}
                onClick={() => void run({ visibility: "hidden" }, "Question hidden")}
              >
                <EyeOff aria-hidden />
                Hide
              </Button>
            )}
            <Menu
              label={`More actions for the question from ${q.asker_name}`}
              trigger={<MoreHorizontal />}
              items={[
                {
                  label: "Edit question",
                  icon: <Pencil />,
                  onSelect: () => setEditing(true),
                },
                {
                  label: "Delete",
                  icon: <Trash2 />,
                  destructive: true,
                  onSelect: () => setConfirmDelete(true),
                },
              ]}
            />
          </div>
        )}
      </header>

      <p className="whitespace-pre-line text-sm font-medium text-fg">{q.body}</p>

      {answering ? (
        <AnswerEditor
          initial={q.answer ?? ""}
          pending={action.isPending}
          willEmail={Boolean(q.asker_email && !q.answer_emailed && q.status !== "hidden")}
          onCancel={() => setAnswering(false)}
          onSave={async (text) => {
            if (await run({ answer: text }, "answer")) setAnswering(false);
          }}
        />
      ) : q.answer ? (
        <div className="rounded-md bg-surface-sunken p-3">
          <p className="text-xs font-semibold text-fg">
            Your answer
            {q.answered_at && (
              <span className="font-normal text-fg-subtle"> · {timeAgo(q.answered_at)}</span>
            )}
            {q.answer_emailed && <span className="font-normal text-fg-subtle"> · Emailed</span>}
          </p>
          <p className="mt-1 whitespace-pre-line text-sm text-fg-muted">{q.answer}</p>
          {canModerate && (
            <Button
              size="sm"
              variant="ghost"
              className="mt-1 -ml-2"
              onClick={() => setAnswering(true)}
            >
              Edit answer
            </Button>
          )}
        </div>
      ) : (
        canModerate && (
          <Button size="sm" onClick={() => setAnswering(true)}>
            Answer
          </Button>
        )
      )}

      <OutsideList>
        <EditQuestionDialog
          open={editing}
          question={q}
          onClose={() => setEditing(false)}
          onSave={async (body) => {
            if (await run({ body }, "Question saved")) setEditing(false);
          }}
          pending={action.isPending}
        />
        <ConfirmDialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title="Delete this question?"
          description={
            q.answer
              ? "It and your answer are removed from the product page. This can't be undone."
              : "This can't be undone."
          }
          confirmLabel="Delete"
          destructive
          pending={action.isPending}
          onConfirm={async () => {
            try {
              await action.mutateAsync({ kind: "delete", id: q.id });
              toast.success("Question deleted");
              setConfirmDelete(false);
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Couldn't delete the question");
            }
          }}
        />
      </OutsideList>
    </article>
  );
}

function AnswerEditor({
  initial,
  pending,
  willEmail,
  onCancel,
  onSave,
}: {
  initial: string;
  pending: boolean;
  willEmail: boolean;
  onCancel: () => void;
  onSave: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-xs font-semibold text-fg">
        Your answer
      </label>
      <Textarea
        ref={ref}
        id={id}
        rows={3}
        maxLength={3000}
        value={text}
        aria-describedby={`${id}-hint`}
        onChange={(e) => setText(e.target.value)}
      />
      <p id={`${id}-hint`} className="text-xs text-fg-muted">
        Shoppers see it on the product page.
        {willEmail ? " The shopper who asked gets it by email." : ""}
      </p>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button
          size="sm"
          loading={pending}
          disabled={!text.trim() || text.trim() === initial}
          onClick={() => void onSave(text.trim())}
        >
          {initial ? "Save answer" : "Publish answer"}
        </Button>
      </div>
    </div>
  );
}

function EditQuestionDialog({
  open,
  question,
  pending,
  onClose,
  onSave,
}: {
  open: boolean;
  question: QuestionView;
  pending: boolean;
  onClose: () => void;
  onSave: (body: string) => Promise<void>;
}) {
  const [text, setText] = useState(question.body);
  useEffect(() => {
    if (open) setText(question.body);
  }, [open, question.body]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Edit question"
      description="Fix a typo or take out personal details. Shoppers see the question as you save it."
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={!text.trim() || text.trim() === question.body}
            onClick={() => void onSave(text.trim())}
          >
            Save
          </Button>
        </>
      }
    >
      <Field label="Question">
        {(f) => (
          <Textarea
            id={f.id}
            aria-describedby={f.describedBy}
            rows={3}
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
    </Dialog>
  );
}

/** "Add question": one the store is often asked, with its answer. */
function AddQuestionDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const action = useQuestionAction();
  const [product, setProduct] = useState<ProductListItem | null>(null);
  const [body, setBody] = useState("");
  const [answer, setAnswer] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setProduct(null);
    setBody("");
    setAnswer("");
    setErrors({});
  }, [open]);

  const submit = async () => {
    const found: Record<string, string> = {};
    if (!product) found.product = "Choose a product";
    if (!body.trim()) found.body = "Enter the question";
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await action.mutateAsync({
        kind: "create",
        body: {
          product_id: product!.id,
          body: body.trim(),
          ...(answer.trim() ? { answer: answer.trim() } : {}),
        },
      });
      toast.success(answer.trim() ? "Question published" : "Question added to Pending");
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields.length) {
        const next: Record<string, string> = {};
        for (const f of e.fields) next[f.path === "product_id" ? "product" : f.path] = f.message;
        setErrors(next);
      } else toast.error(e instanceof Error ? e.message : "Couldn't add the question");
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add question"
      description="With an answer, the question is published on the selected product page."
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={action.isPending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={action.isPending}>
            Add question
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ProductPicker value={product} onChange={setProduct} error={errors.product} />
        <Field label="Question" error={errors.body}>
          {(f) => (
            <Textarea
              id={f.id}
              aria-describedby={f.describedBy}
              invalid={f.invalid}
              rows={2}
              maxLength={1000}
              value={body}
              placeholder="Is it machine washable?"
              onChange={(e) => setBody(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Answer (optional)"
          error={errors.answer}
          hint="Without one, it waits for your answer."
        >
          {(f) => (
            <Textarea
              id={f.id}
              aria-describedby={f.describedBy}
              invalid={f.invalid}
              rows={3}
              maxLength={3000}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
