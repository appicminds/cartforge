import { describe, expect, it } from "vitest";
import { readTable } from "@cartforge/server-kit/csv";
import {
  handleFromUrl,
  parseRating,
  parseReviewDate,
  parseReviewStatus,
  parseReviews,
} from "./review-import-mapping";

const table = (csv: string) => readTable(Buffer.from(csv));
const NOW = new Date("2026-12-11T12:00:00Z");

describe("review import mapping", () => {
  it("reads a Judge.me export", () => {
    const p = parseReviews(
      table(
        "title,body,rating,review_date,source,curated,reviewer_name,reviewer_email,product_id,product_handle,reply,reply_date,picture_urls,ip_address,location\n" +
          'Love it,"Soft, warm.",5,2024-03-05 14:20:00 UTC,web,ok,Ayesha K.,AYESHA@example.com,123,black-abaya,Thank you!,2024-03-06 09:00:00 UTC,"https://cdn.example.com/a.jpg,https://cdn.example.com/b.jpg",1.2.3.4,"Lahore, Pakistan"\n' +
          ",,4,2024-03-07,web,not-yet,Bilal,,123,black-abaya,,,,,\n" +
          "Buy now,http://x.co,1,2024-03-08,web,spam,Bot,,123,black-abaya,,,,,\n",
      ),
      NOW,
    );
    expect(p.format).toBe("judgeme");
    expect(p.issues).toEqual([]);
    expect(p.items).toHaveLength(3);
    expect(p.items[0]).toMatchObject({
      row: 2,
      product: { handle: "black-abaya" },
      rating: 5,
      title: "Love it",
      body: "Soft, warm.",
      author_name: "Ayesha K.",
      author_email: "ayesha@example.com",
      author_country: "PK",
      status: "published",
      submitted_at: "2024-03-05T14:20:00.000Z",
      reply: "Thank you!",
      replied_at: "2024-03-06T09:00:00.000Z",
      photos: ["https://cdn.example.com/a.jpg", "https://cdn.example.com/b.jpg"],
    });
    expect(p.items[1]).toMatchObject({ status: "pending", body: "", title: null });
    expect(p.items[2]!.status).toBe("spam");
    expect(p.columns.find((c) => c.header === "ip_address")!.used_as).toBeNull();
  });

  it("reads Shopify Product Reviews, Yotpo and Loox exports", () => {
    const shopify = parseReviews(
      table(
        "product_handle,state,rating,title,author,email,location,body,reply,created_at,replied_at\n" +
          "linen-throw,unpublished,3,Ok,Sara,sara@example.com,US,Fine.,,2023-01-02T10:00:00-05:00,\n",
      ),
      NOW,
    );
    expect(shopify.format).toBe("shopify");
    expect(shopify.items[0]).toMatchObject({
      status: "hidden",
      author_country: "US",
      submitted_at: "2023-01-02T15:00:00.000Z",
    });

    const yotpo = parseReviews(
      table(
        "Review Title,Review Content,Review Score,Date,Product ID,Product Title,Product URL,Display Name,Email,Published,Comments Content,Product SKU\n" +
          "Great,Works well,4,03/25/2023,9,Linen Throw,https://shop.example/products/linen-throw?variant=2,Omar,,true,Glad you like it,LT-1\n",
      ),
      NOW,
    );
    expect(yotpo.format).toBe("yotpo");
    expect(yotpo.items[0]).toMatchObject({
      product: { handle: "linen-throw", sku: "LT-1", title: "Linen Throw" },
      rating: 4,
      title: "Great",
      body: "Works well",
      author_name: "Omar",
      status: "published",
      submitted_at: "2023-03-25T00:00:00.000Z",
      reply: "Glad you like it",
    });

    const loox = parseReviews(
      table(
        "id,status,rating,email,nickname,review,date,img,handle,verified_purchase\n" +
          "1,active,5,a@b.co,Zara,Lovely,2022-07-01,https://cdn.example.com/x.jpg,linen-throw,true\n",
      ),
      NOW,
    );
    expect(loox.format).toBe("loox");
    expect(loox.items[0]).toMatchObject({
      author_name: "Zara",
      body: "Lovely",
      photos: ["https://cdn.example.com/x.jpg"],
    });
  });

  it("reports rows it can't import and fixes what it can", () => {
    const p = parseReviews(
      table(
        "Handle,Stars,Review,Name,Email,Date,Photos\n" +
          "a,,Text,A,,,\n" +
          "b,9,Text,B,,,\n" +
          ",5,Store review,C,,,\n" +
          `c,5,${"x".repeat(5100)},,not-an-email,someday,https://1.jpg https://2.jpg https://3.jpg https://4.jpg https://5.jpg https://6.jpg\n` +
          "d,5,From the future,D,,2099-01-01,\n",
      ),
      NOW,
    );
    expect(p.format).toBe("spreadsheet");
    expect(p.issues.filter((i) => i.level === "error").map((i) => i.row)).toEqual([2, 3, 4]);
    const c = p.items.find((i) => i.product.handle === "c")!;
    expect(c.body).toHaveLength(5000);
    expect(c.author_name).toBe("Customer");
    expect(c.author_email).toBeNull();
    expect(c.photos).toHaveLength(5);
    expect(c.submitted_at).toBe(NOW.toISOString());
    expect(p.issues.filter((i) => i.row === 5 && i.level === "warning")).toHaveLength(4);
    expect(p.items.find((i) => i.product.handle === "d")!.submitted_at).toBe(NOW.toISOString());
  });

  it("parses ratings, dates, statuses and product links", () => {
    expect(parseRating("4.0")).toBe(4);
    expect(parseRating("4/5")).toBe(4);
    expect(parseRating("8/10")).toBe(4);
    expect(parseRating("★★★☆☆")).toBe(3);
    expect(parseRating("0")).toBeNaN();
    expect(parseRating("good")).toBeNaN();
    expect(parseRating("")).toBeNull();

    expect(parseReviewDate("25/03/2023")!.toISOString()).toBe("2023-03-25T00:00:00.000Z");
    expect(parseReviewDate("1700000000")!.toISOString()).toBe("2023-11-14T22:13:20.000Z");
    expect(parseReviewDate("2024-03-05 14:20:00 +0500")!.toISOString()).toBe(
      "2024-03-05T09:20:00.000Z",
    );
    expect(Number.isNaN(parseReviewDate("someday")!.getTime())).toBe(true);

    expect(parseReviewStatus("not-yet")).toBe("pending");
    expect(parseReviewStatus("FALSE")).toBe("hidden");
    expect(parseReviewStatus("whatever")).toBeNull();

    expect(handleFromUrl("https://x.pk/products/Black-Abaya?variant=1")).toBe("black-abaya");
    expect(handleFromUrl("https://x.pk/collections/all")).toBeNull();
  });
});
