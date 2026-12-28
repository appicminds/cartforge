import { REVIEW_MAX_PHOTOS, type ImportFormat } from "@cartforge/types";
import type { CsvTable } from "@cartforge/server-kit/csv";
import {
  columnsReport,
  countryCode,
  locate,
  norm,
  type FieldSpec,
  type ImportIssue,
  type ParsedImport,
} from "@cartforge/server-kit/imports/mapping";

/**
 * Reviews from a spreadsheet: exports of Judge.me, Shopify Product Reviews, Loox and
 * Yotpo as they are, ShopsYard's own export, or any sheet with a product (handle, SKU,
 * link or name), a rating and the review. Column names are matched loosely.
 */

export type ImportedReviewStatus = "published" | "pending" | "hidden" | "spam";

export interface ReviewDraft {
  /** Spreadsheet row (header = 1). */
  row: number;
  product: { handle: string | null; sku: string | null; title: string | null };
  /** Filled in once the product is found in the store. */
  product_id?: string;
  product_title?: string;
  rating: number;
  title: string | null;
  body: string;
  author_name: string;
  author_email: string | null;
  author_country: string | null;
  status: ImportedReviewStatus;
  /** ISO date-time; the original date the review was written. */
  submitted_at: string;
  reply: string | null;
  replied_at: string | null;
  photos: string[];
}

const SPEC = {
  handle: { label: "Product handle", aliases: ["producthandle", "handle", "productslug", "slug"] },
  sku: { label: "Product SKU", aliases: ["productsku", "sku", "variantsku"] },
  url: { label: "Product link", aliases: ["producturl", "productlink", "url"] },
  product_title: {
    label: "Product name",
    aliases: ["producttitle", "productname", "product"],
  },
  rating: {
    label: "Rating",
    aliases: ["rating", "reviewscore", "score", "stars", "starrating", "rate"],
  },
  title: { label: "Title", aliases: ["reviewtitle", "title", "headline", "subject"] },
  body: {
    label: "Review",
    aliases: [
      "body",
      "reviewcontent",
      "reviewbody",
      "reviewtext",
      "review",
      "content",
      "text",
      "comment",
      "message",
    ],
  },
  author_name: {
    label: "Name",
    aliases: [
      "reviewername",
      "authorname",
      "author",
      "displayname",
      "nickname",
      "fullname",
      "customername",
      "reviewer",
      "name",
    ],
  },
  author_email: {
    label: "Email",
    aliases: ["revieweremail", "authoremail", "customeremail", "email", "emailaddress"],
  },
  country: {
    label: "Country",
    aliases: ["authorcountry", "countrycode", "country", "location"],
  },
  status: { label: "Status", aliases: ["curated", "state", "status", "published"] },
  date: {
    label: "Date",
    aliases: [
      "reviewdate",
      "submittedat",
      "createdat",
      "date",
      "reviewedat",
      "created",
      "datecreated",
      "time",
    ],
  },
  reply: {
    label: "Store reply",
    aliases: [
      "reply",
      "replybody",
      "storereply",
      "merchantreply",
      "commentscontent",
      "commentcontent",
      "response",
    ],
  },
  replied_at: {
    label: "Reply date",
    aliases: ["replydate", "repliedat", "commentdate", "commentsdate", "responsedate"],
  },
  photos: {
    label: "Photos",
    aliases: [
      "pictureurls",
      "photourls",
      "imageurls",
      "mediaurls",
      "reviewimages",
      "img",
      "images",
      "photos",
      "pictures",
      "photourl",
      "imageurl",
    ],
  },
} satisfies FieldSpec;

export function detectReviewFormat(headers: string[]): ImportFormat {
  const k = new Set(headers.map(norm));
  if (k.has("curated") || (k.has("pictureurls") && k.has("reviewername"))) return "judgeme";
  if (k.has("reviewscore") || k.has("reviewcontent")) return "yotpo";
  if (k.has("nickname") || k.has("img") || (k.has("fullname") && k.has("verifiedpurchase")))
    return "loox";
  if (k.has("producthandle") && k.has("authorname") && k.has("source")) return "shopsyard";
  if (k.has("producthandle") && k.has("state") && k.has("author")) return "shopify";
  return "spreadsheet";
}

/** "5", "4.0", "4/5", "★★★★☆" → 1–5; null when empty, NaN when not a rating. */
export function parseRating(v: string | undefined): number | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  if (/[★⭐]/.test(s)) return (s.match(/[★⭐]/g) ?? []).length;
  const m = /^(\d+(?:[.,]\d+)?)\s*(?:\/\s*(\d+))?/.exec(s);
  if (!m) return Number.NaN;
  let n = Number(m[1]!.replace(",", "."));
  const out = m[2] ? Number(m[2]) : 5;
  if (out !== 5 && out > 0) n = (n / out) * 5;
  const r = Math.round(n);
  return r >= 1 && r <= 5 ? r : Number.NaN;
}

/**
 * Dates as review apps write them: ISO, "2024-03-05 14:20:00 UTC", "03/05/2024"
 * (US order unless the first number is over 12), Unix seconds or milliseconds.
 * null when empty, an invalid Date when unreadable.
 */
export function parseReviewDate(v: string | undefined): Date | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  if (/^\d{10}$/.test(s)) return new Date(Number(s) * 1000);
  if (/^\d{13}$/.test(s)) return new Date(Number(s));
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (dmy) {
    const [a, b] = [Number(dmy[1]), Number(dmy[2])];
    const [month, day] = a > 12 ? [b, a] : [a, b];
    return new Date(
      Date.UTC(
        Number(dmy[3]),
        month - 1,
        day,
        Number(dmy[4] ?? 0),
        Number(dmy[5] ?? 0),
        Number(dmy[6] ?? 0),
      ),
    );
  }
  const iso = s
    .replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2")
    .replace(/\s*UTC$/i, "Z")
    .replace(/\s+([+-]\d{2}):?(\d{2})$/, "$1:$2");
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00Z` : iso);
  return d;
}

const PUBLISHED = new Set([
  "published",
  "ok",
  "approved",
  "active",
  "visible",
  "public",
  "true",
  "yes",
  "y",
  "1",
]);
const PENDING = new Set(["pending", "notyet", "awaiting", "unmoderated", "new", "inreview"]);
const HIDDEN = new Set([
  "hidden",
  "unpublished",
  "rejected",
  "archived",
  "inactive",
  "deleted",
  "false",
  "no",
  "n",
  "0",
]);

export function parseReviewStatus(v: string | undefined): ImportedReviewStatus | null {
  const s = norm(v ?? "");
  if (!s) return null;
  if (PUBLISHED.has(s)) return "published";
  if (PENDING.has(s)) return "pending";
  if (s === "spam") return "spam";
  if (HIDDEN.has(s)) return "hidden";
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The handle in a product link: https://shop.example/products/black-abaya?variant=1 → black-abaya. */
export function handleFromUrl(v: string | undefined): string | null {
  const m = /\/products\/([^/?#]+)/i.exec(v ?? "");
  return m ? decodeURIComponent(m[1]!).toLowerCase() : null;
}

export function parseReviews(table: CsvTable, now = new Date()): ParsedImport<ReviewDraft> {
  const { at, used } = locate(table.headers, SPEC);
  const issues: ImportIssue[] = [];
  const items: ReviewDraft[] = [];
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");

  table.rows.forEach((r, idx) => {
    const row = idx + 2;
    const warn = (message: string) => issues.push({ row, level: "warning", message });
    const fail = (message: string) => issues.push({ row, level: "error", message });

    const handle = cell(r, at.handle).toLowerCase() || handleFromUrl(cell(r, at.url));
    const sku = cell(r, at.sku) || null;
    const productTitle = cell(r, at.product_title) || null;
    if (!handle && !sku && !productTitle)
      return fail("No product (handle, SKU, link or product name). Store reviews aren't imported.");

    const rating = parseRating(cell(r, at.rating));
    if (rating === null) return fail("No rating.");
    if (Number.isNaN(rating)) return fail(`Rating "${cell(r, at.rating)}" isn't 1 to 5 stars.`);

    let body = cell(r, at.body);
    if (body.length > 5000) {
      body = body.slice(0, 5000);
      warn("The review was longer than 5,000 characters and was shortened.");
    }
    let title = cell(r, at.title) || null;
    if (title && title.length > 120) title = title.slice(0, 120);

    let email: string | null = cell(r, at.author_email).toLowerCase() || null;
    if (email && (!EMAIL.test(email) || email.length > 254)) {
      warn(`Email "${email}" isn't valid and was left out.`);
      email = null;
    }
    const name = cell(r, at.author_name).slice(0, 80) || "Customer";

    const rawDate = cell(r, at.date);
    let submitted = parseReviewDate(rawDate);
    if (submitted && Number.isNaN(submitted.getTime())) {
      warn(`Date "${rawDate}" wasn't understood; today's date is used.`);
      submitted = null;
    }
    if (!submitted || submitted > now) submitted = now;
    submitted = new Date(Math.floor(submitted.getTime() / 1000) * 1000);

    const rawStatus = cell(r, at.status);
    const status = parseReviewStatus(rawStatus);
    if (rawStatus && !status) warn(`Status "${rawStatus}" wasn't understood; it's published.`);

    let reply = cell(r, at.reply) || null;
    if (reply && reply.length > 2000) {
      reply = reply.slice(0, 2000);
      warn("The store reply was longer than 2,000 characters and was shortened.");
    }
    const repliedAt = reply ? parseReviewDate(cell(r, at.replied_at)) : null;

    const links = [
      ...new Set(
        cell(r, at.photos)
          .split(/[\s,;|]+/)
          .filter((l) => /^https?:\/\//i.test(l)),
      ),
    ];
    if (links.length > REVIEW_MAX_PHOTOS)
      warn(`Only the first ${REVIEW_MAX_PHOTOS} of ${links.length} photos are imported.`);

    const location = cell(r, at.country);
    items.push({
      row,
      product: { handle, sku, title: productTitle },
      rating,
      title,
      body,
      author_name: name,
      author_email: email,
      author_country: countryCode(location) ?? countryCode(location.split(",").pop()) ?? null,
      status: status ?? "published",
      submitted_at: submitted.toISOString(),
      reply,
      replied_at:
        reply && repliedAt && !Number.isNaN(repliedAt.getTime())
          ? repliedAt.toISOString()
          : reply
            ? submitted.toISOString()
            : null,
      photos: links.slice(0, REVIEW_MAX_PHOTOS),
    });
  });

  return {
    format: detectReviewFormat(table.headers),
    columns: columnsReport(table.headers, used),
    items,
    issues,
  };
}
