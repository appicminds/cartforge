"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  BadgeCheck,
  Eye,
  EyeOff,
  Mail,
  MessageSquareReply,
  MoreHorizontal,
  Flag,
  Highlighter,
  ImageDown,
  Pin,
  PinOff,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type { ReviewStatus, ReviewView } from "@cartforge/types";
import {
  Badge,
  Button,
  ConfirmDialog,
  IconButton,
  Menu,
  Textarea,
  cn,
  useToast,
} from "@cartforge/ui";
import { REVIEW_HIGHLIGHTS_PER_REVIEW } from "@cartforge/types";
import { useReviewAction, useReviewHighlightAction } from "@/lib/reviews";
import { AddHighlightDialog } from "./highlight-dialog";
import { ReviewMedia } from "./media-viewer";
import { PrivateReplyDialog } from "./private-reply-dialog";
import { ShareImageDialog } from "./share-image";
import { Stars } from "./stars";

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  published: "Published",
  pending: "Pending",
  hidden: "Hidden",
  spam: "Spam",
};
const STATUS_TONE = {
  published: "success",
  pending: "warning",
  hidden: "neutral",
  spam: "danger",
} as const;
const SOURCE_LABEL: Record<ReviewView["source"], string | null> = {
  email_request: null,
  storefront: null,
  import: "Imported",
  admin: "Added by the store",
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const dayFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
export function timeAgo(iso: string, now = Date.now()): string {
  const s = (new Date(iso).getTime() - now) / 1000;
  const abs = Math.abs(s);
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
  return dayFmt.format(new Date(iso));
}

/**
 * One review in the moderation list: who, stars, what they wrote, the store's
 * reply, and the actions a moderator needs on it.
 */
export function ReviewCard({
  review,
  selected,
  onSelect,
  canModerate,
}: {
  review: ReviewView;
  selected?: boolean;
  /** Without it the card has no select box (e.g. on the Dashboard). */
  onSelect?: (checked: boolean) => void;
  canModerate: boolean;
}) {
  const toast = useToast();
  const action = useReviewAction();
  const [replying, setReplying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [highlighting, setHighlighting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const highlight = useReviewHighlightAction();
  const headingId = useId();
  const source = SOURCE_LABEL[review.source];

  const run = async (body: Parameters<typeof update>[0], done: string) => {
    try {
      await update(body);
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't update the review");
    }
  };
  const update = (body: { status?: ReviewStatus; featured?: boolean; reply?: string | null }) =>
    action.mutateAsync({ kind: "update", id: review.id, body });

  const remove = async () => {
    try {
      await action.mutateAsync({ kind: "delete", id: review.id });
      toast.success("Review deleted");
      setConfirmDelete(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete the review");
    }
  };

  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        "flex gap-4 border-b border-border p-4 last:border-b-0",
        selected && "bg-primary-subtle/40",
      )}
    >
      {canModerate && onSelect && (
        <input
          type="checkbox"
          aria-label={`Select review by ${review.author_name}`}
          className="mt-1 size-4 shrink-0 accent-primary"
          checked={selected ?? false}
          onChange={(e) => onSelect(e.target.checked)}
        />
      )}

      <div className="min-w-0 flex-1 space-y-3">
        <header className="flex flex-wrap items-start gap-3">
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-xs font-semibold text-fg-muted"
          >
            {initials(review.author_name)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 id={headingId} className="text-sm font-semibold text-fg">
                {review.author_name}
              </h3>
              {review.verified && (
                <Badge tone="success">
                  <BadgeCheck aria-hidden className="size-3.5" />
                  Verified buyer
                </Badge>
              )}
              {source && <Badge>{source}</Badge>}
              <Badge tone={STATUS_TONE[review.status]}>{STATUS_LABEL[review.status]}</Badge>
              {review.featured && (
                <Badge tone="primary">
                  <Pin aria-hidden className="size-3" />
                  Featured
                </Badge>
              )}
              {review.report_count > 0 && (
                <Badge tone="warning">
                  <Flag aria-hidden className="size-3" />
                  Reported {review.report_count === 1 ? "once" : `${review.report_count} times`}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-fg-subtle">
              <time
                dateTime={review.submitted_at}
                title={new Date(review.submitted_at).toLocaleString()}
              >
                {timeAgo(review.submitted_at)}
              </time>
              {review.author_email && <> · {review.author_email}</>}
              {review.author_country && <> · {review.author_country}</>}
            </p>
          </div>
          {canModerate && (
            <div className="flex items-center gap-1">
              {review.status === "published" ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={action.isPending}
                  onClick={() => void run({ status: "hidden" }, "Review hidden")}
                >
                  <EyeOff aria-hidden />
                  Hide
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={action.isPending}
                  onClick={() => void run({ status: "published" }, "Review published")}
                >
                  <Eye aria-hidden />
                  Publish
                </Button>
              )}
              <Menu
                label={`More actions for the review by ${review.author_name}`}
                trigger={<MoreHorizontal />}
                items={[
                  {
                    label: review.reply ? "Edit reply" : "Reply publicly",
                    icon: <MessageSquareReply />,
                    onSelect: () => setReplying(true),
                  },
                  ...(review.author_email
                    ? [
                        {
                          label: "Reply privately",
                          icon: <Mail />,
                          onSelect: () => setEmailing(true),
                        },
                      ]
                    : []),
                  ...(review.body.trim() && review.highlights.length < REVIEW_HIGHLIGHTS_PER_REVIEW
                    ? [
                        {
                          label: "Add highlight",
                          icon: <Highlighter />,
                          onSelect: () => setHighlighting(true),
                        },
                      ]
                    : []),
                  {
                    label: "Share image",
                    icon: <ImageDown />,
                    onSelect: () => setSharing(true),
                  },
                  review.featured
                    ? {
                        label: "Stop featuring",
                        icon: <PinOff />,
                        onSelect: () => void run({ featured: false }, "No longer featured"),
                      }
                    : {
                        label: "Feature",
                        icon: <Pin />,
                        onSelect: () => void run({ featured: true }, "Review featured"),
                      },
                  ...(review.status === "spam"
                    ? []
                    : [
                        {
                          label: "Mark as spam",
                          icon: <ShieldAlert />,
                          onSelect: () => void run({ status: "spam" }, "Marked as spam"),
                        },
                      ]),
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

        <div className="space-y-1">
          <Stars rating={review.rating} />
          {review.title && <p className="text-sm font-semibold text-fg">{review.title}</p>}
          {review.body ? (
            <p className="whitespace-pre-line text-sm text-fg-muted">{review.body}</p>
          ) : (
            <p className="text-sm italic text-fg-subtle">No written review, just stars.</p>
          )}
        </div>

        {review.answers.length > 0 && (
          <dl
            aria-label="Answers to your extra questions"
            className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
          >
            {review.answers.map((a) => (
              <div key={a.question_id} className="flex gap-1">
                <dt className="text-fg-muted">{a.question}</dt>
                <dd className="font-medium text-fg">{a.text}</dd>
              </div>
            ))}
          </dl>
        )}

        {review.highlights.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-fg">Highlights</p>
            <ul className="mt-1 space-y-1">
              {review.highlights.map((h) => (
                <li key={h.id} className="flex items-start gap-2 text-sm text-fg-muted">
                  <span className="flex-1 border-l-2 border-primary pl-2">“{h.text}”</span>
                  {canModerate && (
                    <IconButton
                      label={`Remove highlight: ${h.text}`}
                      icon={<X />}
                      disabled={highlight.isPending}
                      onClick={() =>
                        highlight.mutate(
                          { kind: "remove", review_id: review.id, id: h.id },
                          {
                            onSuccess: () => toast.success("Highlight removed"),
                            onError: (e) => toast.error(e.message),
                          },
                        )
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <ReviewMedia media={review.media} author={review.author_name} />

        <p className="flex items-center gap-2 text-xs text-fg-muted">
          {review.product.image_url ? (
            <img
              src={review.product.image_url}
              alt=""
              className="size-6 rounded border border-border object-cover"
            />
          ) : null}
          <span>
            On{" "}
            <Link
              href={`/admin/products/${review.product.id}`}
              className="font-medium text-fg underline-offset-2 hover:underline"
            >
              {review.product.title}
            </Link>
            {review.variant_title && <> · {review.variant_title}</>}
          </span>
        </p>

        {replying ? (
          <ReplyEditor
            initial={review.reply?.body ?? ""}
            pending={action.isPending}
            onCancel={() => setReplying(false)}
            onSave={async (text) => {
              await run({ reply: text || null }, text ? "Reply posted" : "Reply removed");
              setReplying(false);
            }}
          />
        ) : review.reply ? (
          <div className="rounded-lg border-l-2 border-primary bg-surface-sunken px-3 py-2">
            <p className="text-xs font-semibold text-fg">
              Your reply{" "}
              <span className="font-normal text-fg-subtle">
                · {timeAgo(review.reply.replied_at)}
              </span>
            </p>
            <p className="mt-1 whitespace-pre-line text-sm text-fg-muted">{review.reply.body}</p>
            {canModerate && (
              <Button
                size="sm"
                variant="link"
                className="h-auto px-0"
                onClick={() => setReplying(true)}
              >
                Edit reply
              </Button>
            )}
          </div>
        ) : null}
        {review.private_replied_at && (
          <p className="text-xs text-fg-muted">
            You replied privately by email · {timeAgo(review.private_replied_at)}
          </p>
        )}
      </div>

      <OutsideList>
        {review.author_email && (
          <PrivateReplyDialog review={review} open={emailing} onClose={() => setEmailing(false)} />
        )}
        {highlighting && (
          <AddHighlightDialog review={review} open onClose={() => setHighlighting(false)} />
        )}
        {sharing && <ShareImageDialog review={review} open onClose={() => setSharing(false)} />}
        <ConfirmDialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => void remove()}
          title="Delete this review?"
          description={`The review by ${review.author_name} and its photos will be deleted for good. To take it off your store but keep it, hide it instead.`}
          confirmLabel="Delete review"
          destructive
          pending={action.isPending}
        />
      </OutsideList>
    </article>
  );
}

function ReplyEditor({
  initial,
  pending,
  onCancel,
  onSave,
}: {
  initial: string;
  pending: boolean;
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
        Public reply
      </label>
      <Textarea
        ref={ref}
        id={id}
        rows={3}
        maxLength={2000}
        value={text}
        placeholder="Thank the reviewer or answer their question. Shoppers will see this under the review."
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        {initial && (
          <Button
            size="sm"
            variant="ghost"
            className="mr-auto text-danger"
            disabled={pending}
            onClick={() => void onSave("")}
          >
            Remove reply
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button
          size="sm"
          loading={pending}
          disabled={!text.trim() || text.trim() === initial}
          onClick={() => void onSave(text.trim())}
        >
          {initial ? "Save reply" : "Post reply"}
        </Button>
      </div>
    </div>
  );
}

/**
 * The card's dialogs go at the end of the page, not inside the card: the list fades while it
 * reloads, and a dialog inside it would fade with it.
 */
export function OutsideList({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? createPortal(children, document.body) : null;
}
