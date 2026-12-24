import {
  reviewEmailDef,
  REVIEW_EMAIL_KEYS,
  type ReviewEmailKey,
  type ReviewEmailView,
  type ReviewEmailWords,
} from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import { formatMoney } from "../common/money";
import { renderEmail, type EmailBrand, type EmailContent, type EmailItem } from "../mail/layout";

/**
 * The Reviews app's emails (docs/APPS.md §6.2): one design each, built from the words and
 * blocks the merchant set in Settings → Emails. Real sends, the editor's preview and test
 * sends all go through the composers below, so the preview is exactly what customers get.
 */

/** The reward as shoppers read it: "10%" or "PKR 500". */
export function rewardLabel(
  s: Pick<ReviewsSettings, "thank_you_type" | "thank_you_fixed_minor" | "thank_you_percent">,
  currency: string,
): string {
  return s.thank_you_type === "fixed"
    ? formatMoney(s.thank_you_fixed_minor, currency)
    : `${s.thank_you_percent}%`;
}

/** The reward line in request emails, or null when the reward is off. */
export const rewardLine = (
  s: Pick<
    ReviewsSettings,
    "thank_you_enabled" | "thank_you_type" | "thank_you_fixed_minor" | "thank_you_percent"
  >,
  currency: string,
) =>
  s.thank_you_enabled
    ? `Add a photo or video and get ${rewardLabel(s, currency)} off your next order.`
    : null;

/** An email's words and blocks after the merchant's changes. */
export function reviewEmailView(key: ReviewEmailKey, s: Pick<ReviewsSettings, "emails">) {
  const def = reviewEmailDef(key);
  const o = s.emails?.[key] ?? {};
  const words: ReviewEmailWords = {
    subject: o.subject ?? def.defaults.subject,
    heading: o.heading ?? def.defaults.heading,
    body: o.body ?? def.defaults.body,
    button: o.button ?? def.defaults.button,
  };
  const blocks = Object.fromEntries(def.blocks.map((b) => [b.key, o.blocks?.[b.key] ?? true]));
  const edited =
    (Object.keys(words) as (keyof ReviewEmailWords)[]).some((k) => o[k] !== undefined) ||
    Object.values(blocks).some((v) => !v);
  return { key, words, blocks, edited } satisfies ReviewEmailView;
}

export const allReviewEmailViews = (s: Pick<ReviewsSettings, "emails">) =>
  REVIEW_EMAIL_KEYS.map((k) => reviewEmailView(k, s));

/**
 * Fills {placeholders}. Unknown ones are left as typed, so a typo shows in the preview.
 * A missing first name reads "there" ("Hi there,").
 */
export function fillWords(text: string, vars: Record<string, string | undefined>): string {
  return text
    .replace(/\{(\w+)\}/g, (all, k: string) => {
      if (k === "first_name") return vars.first_name?.trim() || "there";
      const v = vars[k];
      return v === undefined ? all : v;
    })
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

function render(
  view: ReviewEmailView,
  vars: Record<string, string | undefined>,
  brand: EmailBrand,
  parts: Omit<EmailContent, "brand" | "heading" | "paragraphs"> & { paragraphs?: string[] },
): Rendered {
  const body = fillWords(view.words.body, vars)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    subject: fillWords(view.words.subject, vars)
      .replace(/[\r\n]+/g, " ")
      .slice(0, 200),
    ...renderEmail({
      brand,
      heading: fillWords(view.words.heading, vars),
      ...parts,
      paragraphs: [...body, ...(parts.paragraphs ?? [])],
    }),
  };
}

const button = (view: ReviewEmailView, vars: Record<string, string | undefined>, url: string) => ({
  label: fillWords(view.words.button, vars) || reviewEmailDef(view.key).defaults.button,
  url,
});

/** Wraps a link so a click is recorded (identity when tracking is off, e.g. in previews). */
export type Track = (url: string) => string;
const untracked: Track = (u) => u;

// ───────────────────────────── Buyer emails ─────────────────────────────

export interface RequestData {
  storeName: string;
  firstName: string | null;
  orderNumber: string;
  items: EmailItem[];
  /** "Add a photo or video and get 10% off your next order." when the reward is on. */
  rewardLine: string | null;
  write: string;
  unsubscribe: string;
  track?: Track;
  pixel?: string;
}

export function requestEmail(
  kind: "request" | "reminder",
  s: Pick<ReviewsSettings, "emails">,
  brand: EmailBrand,
  d: RequestData,
): Rendered {
  const view = reviewEmailView(kind, s);
  const vars = {
    first_name: d.firstName ?? "",
    store_name: d.storeName,
    order_number: d.orderNumber,
  };
  const track = d.track ?? untracked;
  return render(view, vars, brand, {
    preheader:
      kind === "request"
        ? `Tell other shoppers what you think of your order ${d.orderNumber}.`
        : `There's still time to review your order ${d.orderNumber}.`,
    ...(view.blocks.products && { items: d.items }),
    button: button(view, vars, track(d.write)),
    after: [
      ...(view.blocks.reward && d.rewardLine ? [d.rewardLine] : []),
      "You can add up to 5 photos and a short video to each review.",
    ],
    footer: `You're getting this email because you ordered from ${d.storeName}.`,
    footerLink: { label: "Unsubscribe from review emails", url: d.unsubscribe },
    pixel: d.pixel,
  });
}

export interface RewardData {
  storeName: string;
  firstName: string | null;
  /** "10%" or "PKR 500". */
  discount: string;
  code: string;
  /** "12 January 2027". */
  ends: string;
  shop: string | null;
}

export function rewardEmail(
  s: Pick<ReviewsSettings, "emails">,
  brand: EmailBrand,
  d: RewardData,
): Rendered {
  const view = reviewEmailView("reward", s);
  const vars = { first_name: d.firstName ?? "", store_name: d.storeName, discount: d.discount };
  return render(view, vars, brand, {
    preheader: `Your code for ${d.discount} off: ${d.code}`,
    note: { title: "Your code", body: `${d.code}\nUse it once at checkout before ${d.ends}.` },
    ...(view.blocks.shop_button && d.shop && { button: button(view, vars, d.shop) }),
  });
}

export interface ReplyData {
  storeName: string;
  firstName: string | null;
  product: string;
  reply: string;
  /** Their review's title and text. */
  quote: string;
  /** The product page. */
  link: string | null;
}

export function replyEmail(
  s: Pick<ReviewsSettings, "emails">,
  brand: EmailBrand,
  d: ReplyData,
): Rendered {
  const view = reviewEmailView("reply", s);
  const vars = { first_name: d.firstName ?? "", store_name: d.storeName, product: d.product };
  return render(view, vars, brand, {
    preheader: d.reply.slice(0, 120),
    note: { title: `Reply from ${d.storeName}`, body: d.reply },
    ...(view.blocks.your_review && d.quote && { after: [`Your review: “${d.quote}”`] }),
    ...(d.link && { button: button(view, vars, d.link) }),
    footer: `You're getting this email because you reviewed a product from ${d.storeName}.`,
  });
}

export interface QuestionAnsweredData {
  storeName: string;
  firstName: string | null;
  product: string;
  question: string;
  answer: string;
  /** The product page. */
  link: string | null;
}

export function questionAnsweredEmail(
  s: Pick<ReviewsSettings, "emails">,
  brand: EmailBrand,
  d: QuestionAnsweredData,
): Rendered {
  const view = reviewEmailView("question_answered", s);
  const vars = { first_name: d.firstName ?? "", store_name: d.storeName, product: d.product };
  return render(view, vars, brand, {
    preheader: d.answer.slice(0, 120),
    ...(view.blocks.your_question && { paragraphs: [`You asked: “${d.question}”`] }),
    note: { title: `Answer from ${d.storeName}`, body: d.answer },
    ...(d.link && { button: button(view, vars, d.link) }),
    footer: `You're getting this email because you asked ${d.storeName} a question about a product.`,
  });
}

// ───────────────────────────── Store emails ─────────────────────────────

export interface NewQuestionData {
  storeName: string;
  product: string;
  asker: string;
  question: string;
  /** The question in the admin. */
  open: string;
}

export function newQuestionEmail(
  s: Pick<ReviewsSettings, "emails">,
  brand: EmailBrand,
  d: NewQuestionData,
): Rendered {
  const view = reviewEmailView("new_question", s);
  const vars = { store_name: d.storeName, product: d.product, asker: d.asker };
  return render(view, vars, brand, {
    preheader: d.question.slice(0, 120),
    note: { title: d.asker, body: d.question },
    button: button(view, vars, d.open),
    footer:
      "You get this email because new-question emails are on in Reviews → Settings → Notifications.",
  });
}

export interface NewReviewData {
  storeName: string;
  product: string;
  rating: number;
  author: string;
  title: string | null;
  body: string;
  pending: boolean;
  /** The review in the admin; the Publish button adds &publish=1. */
  open: string;
  verified: boolean;
  media: number;
}

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function newReviewEmail(
  s: Pick<ReviewsSettings, "emails">,
  brand: EmailBrand,
  d: NewReviewData,
): Rendered {
  const view = reviewEmailView("new_review", s);
  const vars = {
    store_name: d.storeName,
    product: d.product,
    rating: String(d.rating),
    author: d.author,
  };
  const facts = [
    d.pending ? "Waiting for your approval." : "It's live on your store.",
    ...(d.verified ? ["Verified buyer."] : []),
    ...(d.media
      ? [`${d.media} photo${d.media === 1 ? "" : "s"} or video${d.media === 1 ? "" : "s"}.`]
      : []),
  ].join(" ");
  return render(view, vars, brand, {
    preheader: `${stars(d.rating)} ${d.title ?? d.body.slice(0, 80)}`,
    paragraphs: [facts],
    ...(view.blocks.review_text &&
      (d.title || d.body) && {
        note: {
          title: `${stars(d.rating)}${d.title ? `  ${d.title}` : ""}`,
          body: d.body || "(No text)",
        },
      }),
    button: button(view, vars, d.open),
    ...(d.pending && {
      button2: { label: "Publish", url: `${d.open}${d.open.includes("?") ? "&" : "?"}publish=1` },
    }),
    footer:
      "You get this email because new-review emails are on in Reviews → Settings → Notifications.",
  });
}

export interface WeeklyData {
  storeName: string;
  collected: number;
  average: number | null;
  sent: number;
  clicks: number;
  pending: number;
  open: string;
}

export function weeklySummaryEmail(
  s: Pick<ReviewsSettings, "emails">,
  brand: EmailBrand,
  d: WeeklyData,
): Rendered {
  const view = reviewEmailView("weekly_summary", s);
  const vars = { store_name: d.storeName };
  return render(view, vars, brand, {
    preheader: `${d.collected} new review${d.collected === 1 ? "" : "s"} this week.`,
    totals: [
      ["Review requests sent", String(d.sent)],
      ["Clicks from review emails", String(d.clicks)],
      ["Average rating", d.average === null ? "–" : d.average.toFixed(1)],
      ["New reviews", String(d.collected)],
    ],
    ...(view.blocks.pending &&
      d.pending > 0 && {
        after: [
          `${d.pending} review${d.pending === 1 ? " is" : "s are"} waiting for your approval.`,
        ],
      }),
    button: button(view, vars, d.open),
    footer:
      "You get this email because the weekly summary is on in Reviews → Settings → Notifications.",
  });
}

// ───────────────────────────── Preview ─────────────────────────────

/** Sample content for the editor's preview and test sends: always labelled as a sample. */
export function sampleReviewEmail(
  key: ReviewEmailKey,
  s: Pick<ReviewsSettings, "emails" | "thank_you_enabled">,
  brand: EmailBrand,
  ctx: {
    storeName: string;
    shop: string;
    admin: string;
    discount: string;
    product: string;
    image?: string;
  },
): Rendered {
  const items: EmailItem[] = [
    { title: ctx.product, quantity: 1, ...(ctx.image && { image: ctx.image }) },
  ];
  switch (key) {
    case "request":
    case "reminder":
      return requestEmail(key, s, brand, {
        storeName: ctx.storeName,
        firstName: "Ayesha",
        orderNumber: "#1042",
        items,
        rewardLine: s.thank_you_enabled
          ? `Add a photo or video and get ${ctx.discount} off your next order.`
          : null,
        write: ctx.shop,
        unsubscribe: ctx.shop,
      });
    case "reward":
      return rewardEmail(s, brand, {
        storeName: ctx.storeName,
        firstName: "Ayesha",
        discount: ctx.discount,
        code: "THANKS-SAMPLE",
        ends: "31 January 2027",
        shop: ctx.shop,
      });
    case "reply":
      return replyEmail(s, brand, {
        storeName: ctx.storeName,
        firstName: "Ayesha",
        product: ctx.product,
        reply: "Thank you so much! We're glad it arrived safely.",
        quote: "Lovely quality and quick delivery.",
        link: ctx.shop,
      });
    case "question_answered":
      return questionAnsweredEmail(s, brand, {
        storeName: ctx.storeName,
        firstName: "Ayesha",
        product: ctx.product,
        question: "Does it come in a larger size?",
        answer: "Yes, it comes in M, L and XL. Pick your size above Add to cart.",
        link: ctx.shop,
      });
    case "new_question":
      return newQuestionEmail(s, brand, {
        storeName: ctx.storeName,
        product: ctx.product,
        asker: "Ayesha K.",
        question: "Does it come in a larger size?",
        open: ctx.admin,
      });
    case "new_review":
      return newReviewEmail(s, brand, {
        storeName: ctx.storeName,
        product: ctx.product,
        rating: 3,
        author: "Ayesha K.",
        title: "Nice, but runs small",
        body: "Lovely fabric. I'd order one size up next time.",
        pending: true,
        open: ctx.admin,
        verified: true,
        media: 1,
      });
    case "weekly_summary":
      return weeklySummaryEmail(s, brand, {
        storeName: ctx.storeName,
        collected: 12,
        average: 4.6,
        sent: 40,
        clicks: 18,
        pending: 2,
        open: ctx.admin,
      });
  }
}
