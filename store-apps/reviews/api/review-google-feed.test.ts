import { describe, expect, it } from "vitest";
import { googleReviewFeed, xml } from "./review-google-feed";

const review = {
  id: "r1",
  rating: 5,
  title: "Great <lamp>",
  body: "Warm & bright\u0001",
  author_name: "Maya L.",
  submitted_at: new Date("2026-03-12T10:00:00Z"),
  solicited: true,
  url: "https://shop.example/products/arc#review-r1",
  product: {
    title: "Arc Lamp",
    url: "https://shop.example/products/arc",
    brand: "Lumen",
    skus: ["US_ARC-1"],
    gtins: [],
  },
};

describe("googleReviewFeed", () => {
  it("writes Google's 2.3 product review format with every value escaped", () => {
    const out = googleReviewFeed("Northwind & Co", [review]);
    expect(out).toContain("<version>2.3</version>");
    expect(out).toContain("<publisher><name>Northwind &amp; Co</name></publisher>");
    expect(out).toContain("<title>Great &lt;lamp&gt;</title>");
    expect(out).toContain("<content>Warm &amp; bright</content>");
    expect(out).toContain('<overall min="1" max="5">5</overall>');
    expect(out).toContain(
      "<product_ids><skus><sku>US_ARC-1</sku></skus><brands><brand>Lumen</brand></brands></product_ids>",
    );
    expect(out).toContain("<collection_method>post_fulfillment</collection_method>");
    expect(out).not.toContain("<gtins>");
  });

  it("leaves out empty parts and lists an empty feed", () => {
    const out = googleReviewFeed("S", [
      {
        ...review,
        title: null,
        solicited: false,
        product: { ...review.product, brand: null, skus: [] },
      },
    ]);
    expect(out).not.toContain("<title>");
    expect(out).not.toContain("<product_ids>");
    expect(out).toContain("<collection_method>unsolicited</collection_method>");
    expect(googleReviewFeed("S", [])).toContain("<reviews>\n</reviews>");
  });

  it("escapes quotes for attributes", () => {
    expect(xml(`a"b'c`)).toBe("a&quot;b&apos;c");
  });
});
