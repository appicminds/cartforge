/**
 * Google's product review feed (XML, schema 2.3), built from plain values so it can be
 * tested without a database. Every value is escaped; nothing private (email, order) goes in.
 * https://developers.google.com/product-review-feeds/schema
 */

export interface FeedReview {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  author_name: string;
  submitted_at: Date;
  /** Asked by email after an order, or written unprompted on the product page. */
  solicited: boolean;
  url: string;
  product: {
    title: string;
    url: string;
    brand: string | null;
    skus: string[];
    gtins: string[];
  };
}

/** Characters XML 1.0 can't hold (control characters other than tab and line breaks). */
// eslint-disable-next-line no-control-regex -- listing the allowed control characters is the point
const XML_BAD = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD]/gu;

export const xml = (s: string) =>
  s
    .replace(XML_BAD, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const tag = (name: string, value: string) => `<${name}>${xml(value)}</${name}>`;
const list = (outer: string, inner: string, values: string[]) =>
  values.length ? `<${outer}>${values.map((v) => tag(inner, v)).join("")}</${outer}>` : "";

export function googleReviewFeed(publisher: string, reviews: FeedReview[]): string {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns:vc="http://www.w3.org/2007/XMLSchema-versioning" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.google.com/shopping/reviews/schema/product/2.3/product_reviews.xsd">',
    "<version>2.3</version>",
    `<publisher>${tag("name", publisher)}</publisher>`,
    "<reviews>",
  ];
  for (const r of reviews) {
    const p = r.product;
    const ids =
      list("gtins", "gtin", p.gtins) +
      list("skus", "sku", p.skus) +
      list("brands", "brand", p.brand ? [p.brand] : []);
    out.push(
      "<review>",
      tag("review_id", r.id),
      `<reviewer><name is_anonymous="false">${xml(r.author_name)}</name></reviewer>`,
      tag("review_timestamp", r.submitted_at.toISOString()),
      r.title ? tag("title", r.title) : "",
      tag("content", r.body),
      `<review_url type="singleton">${xml(r.url)}</review_url>`,
      `<ratings><overall min="1" max="5">${r.rating}</overall></ratings>`,
      "<products><product>",
      ids ? `<product_ids>${ids}</product_ids>` : "",
      tag("product_name", p.title),
      tag("product_url", p.url),
      "</product></products>",
      "<is_spam>false</is_spam>",
      tag("collection_method", r.solicited ? "post_fulfillment" : "unsolicited"),
      "</review>",
    );
  }
  out.push("</reviews>", "</feed>");
  return out.filter(Boolean).join("\n");
}
