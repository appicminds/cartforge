/**
 * The Reviews app's emails (docs/APPS.md §6.2, "Emails"): one design each. The merchant
 * can change the words and turn optional blocks on or off; everything else (layout,
 * logo, colours) comes from the theme. Shared by the API (sending, preview, test send)
 * and the admin editor (defaults, placeholders, block names).
 */

export const REVIEW_EMAIL_KEYS = [
  "request",
  "reminder",
  "reward",
  "reply",
  "question_answered",
  "new_review",
  "new_question",
  "weekly_summary",
] as const;
export type ReviewEmailKey = (typeof REVIEW_EMAIL_KEYS)[number];

/** The words a merchant can change. */
export interface ReviewEmailWords {
  subject: string;
  heading: string;
  body: string;
  button: string;
}

export interface ReviewEmailDef {
  key: ReviewEmailKey;
  audience: "buyer" | "merchant";
  name: string;
  /** When it goes out, in one plain sentence. */
  when: string;
  /** Words in curly braces that are filled in, e.g. {first_name}. */
  placeholders: string[];
  /** Optional parts, on unless turned off. */
  blocks: { key: string; label: string }[];
  defaults: ReviewEmailWords;
}

export const REVIEW_EMAIL_PLACEHOLDER_LABELS: Record<string, string> = {
  first_name: "Customer's first name",
  store_name: "Your store's name",
  order_number: "Order number",
  product: "Product name",
  discount: "Reward amount, e.g. 10%",
  rating: "Star rating",
  author: "Reviewer's name",
  asker: "Name of who asked",
};

export const REVIEW_EMAILS: readonly ReviewEmailDef[] = [
  {
    key: "request",
    audience: "buyer",
    name: "Review request",
    when: "A few days after an order is delivered (Settings → Collecting).",
    placeholders: ["first_name", "store_name", "order_number"],
    blocks: [
      { key: "products", label: "Products from the order, with pictures" },
      { key: "reward", label: "The reward for photos and videos, when it's on" },
    ],
    defaults: {
      subject: "How was your order from {store_name}?",
      heading: "How did we do?",
      body: "Hi {first_name}, thank you for ordering from {store_name}. We'd love to hear what you think. It only takes a minute, and it helps other shoppers choose.",
      button: "Write a review",
    },
  },
  {
    key: "reminder",
    audience: "buyer",
    name: "Reminder",
    when: "Once, if there's no review a few days after the request.",
    placeholders: ["first_name", "store_name", "order_number"],
    blocks: [
      { key: "products", label: "Products from the order, with pictures" },
      { key: "reward", label: "The reward for photos and videos, when it's on" },
    ],
    defaults: {
      subject: "A quick reminder from {store_name}",
      heading: "Still time to leave a review",
      body: "Hi {first_name}, you can still tell other shoppers what you think of your order from {store_name}. A photo or a short video helps them the most.",
      button: "Write a review",
    },
  },
  {
    key: "reward",
    audience: "buyer",
    name: "Reward code",
    when: "When a review with photos or a video goes live and the reward is on.",
    placeholders: ["first_name", "store_name", "discount"],
    blocks: [{ key: "shop_button", label: "Button to your store" }],
    defaults: {
      subject: "A thank-you from {store_name}: {discount} off your next order",
      heading: "Thank you for your review",
      body: "Your review is now live and helps other shoppers choose. As a thank-you, here is {discount} off your next order.",
      button: "Shop now",
    },
  },
  {
    key: "reply",
    audience: "buyer",
    name: "Reply to your review",
    when: "When you reply publicly to a review that has an email address.",
    placeholders: ["first_name", "store_name", "product"],
    blocks: [{ key: "your_review", label: "Their review, quoted" }],
    defaults: {
      subject: "{store_name} replied to your review",
      heading: "A reply to your review",
      body: "Hi {first_name}, thank you for reviewing {product}. Here's our reply:",
      button: "See it on our store",
    },
  },
  {
    key: "question_answered",
    audience: "buyer",
    name: "Question answered",
    when: "The first time you answer a shopper's question.",
    placeholders: ["first_name", "store_name", "product"],
    blocks: [{ key: "your_question", label: "Their question, quoted" }],
    defaults: {
      subject: "{store_name} answered your question",
      heading: "Your question is answered",
      body: "Hi {first_name}, thank you for asking about {product}. Here's our answer:",
      button: "See it on our store",
    },
  },
  {
    key: "new_review",
    audience: "merchant",
    name: "New review",
    when: "To you, for each new review (Settings → Notifications).",
    placeholders: ["store_name", "product", "rating", "author"],
    blocks: [{ key: "review_text", label: "The review's text" }],
    defaults: {
      subject: "New {rating}-star review of {product}",
      heading: "A new review",
      body: "{author} gave {product} {rating} stars.",
      button: "Reply",
    },
  },
  {
    key: "new_question",
    audience: "merchant",
    name: "New question",
    when: "To you, for each question a shopper asks (Settings → Notifications).",
    placeholders: ["store_name", "product", "asker"],
    blocks: [],
    defaults: {
      subject: "New question about {product}",
      heading: "A shopper has a question",
      body: "{asker} asked about {product}. Answer it and they'll get your answer by email.",
      button: "Answer",
    },
  },
  {
    key: "weekly_summary",
    audience: "merchant",
    name: "Weekly summary",
    when: "To you, every Monday (Settings → Notifications).",
    placeholders: ["store_name"],
    blocks: [{ key: "pending", label: "Reviews waiting for you" }],
    defaults: {
      subject: "Your reviews this week at {store_name}",
      heading: "Your week in reviews",
      body: "Here's how reviews did at {store_name} over the last 7 days.",
      button: "Open Reviews",
    },
  },
];

export function reviewEmailDef(key: ReviewEmailKey): ReviewEmailDef {
  return REVIEW_EMAILS.find((e) => e.key === key)!;
}

/** What the editor shows and the API renders: the email's words and blocks after edits. */
export interface ReviewEmailView {
  key: ReviewEmailKey;
  words: ReviewEmailWords;
  blocks: Record<string, boolean>;
  /** Changed from the default words or blocks. */
  edited: boolean;
}

export interface ReviewEmailPreview {
  subject: string;
  html: string;
}
