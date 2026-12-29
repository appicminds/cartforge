import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";
import { png } from "./png";
import { CRON_SECRET, reviewToken, sql } from "./settings";

/**
 * Reviews app, step 7 (docs/APPS.md §4): the whole journey in one go. Reviews is
 * installed, a shopper buys through the real checkout, the store ships and marks the
 * parcel delivered, the cron emails a review request, the shopper writes a review
 * from the link, it's published, and stars show on the product page and its card.
 * Five days are skipped by moving the delivery date back in the database.
 */

const API = process.env.API_URL ?? "http://localhost:4000";

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
    label,
  ).toEqual([]);
}

test.describe("review journey", () => {
  let api: CatalogApi;
  let checkoutBefore: Record<string, unknown> = {};
  let reviewsBefore: Record<string, unknown> = {};
  let courier = "";
  let handle = "";
  const title = `Walnut Tray ${RUN}`;
  const email = `journey+${RUN}@example.com`;

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    const app = await api.post<{ settings: Record<string, unknown> | null }>(
      "/apps/reviews/install",
    );
    const s = app.settings ?? {};
    reviewsBefore = {
      request_delay_days: s.request_delay_days ?? 5,
      auto_publish_min_rating: s.auto_publish_min_rating ?? 4,
    };
    await api.patch("/apps/reviews/settings", {
      request_delay_days: 5,
      auto_publish_min_rating: 4,
    });
    checkoutBefore = await api.call<Record<string, unknown>>("GET", "/settings/checkout");
    await api.call("PUT", "/settings/checkout", {
      ...checkoutBefore,
      cod_enabled: true,
      terms_required: false,
      custom_fields: [],
    });
    courier = `Journey courier ${RUN}`;
    // Two countries, so checkout shows the Country / region list (with one it is fixed and hidden).
    await api.post("/shipping-methods", {
      name: courier,
      price_minor: 0,
      countries: ["US", "CA"],
    });
    handle = (
      await api.post("/products", {
        title,
        price_minor: 3800,
        status: "active",
        inventory_quantity: 10,
      })
    ).handle;
  });

  test.afterAll(async () => {
    await api.call("PUT", "/settings/checkout", checkoutBefore);
    await api.patch("/apps/reviews/settings", reviewsBefore);
  });

  test("order → delivered → email → review → published → stars on the card", async ({ page }) => {
    test.setTimeout(120_000);

    await test.step("the product has no reviews yet", async () => {
      await page.goto(`/products/${handle}`);
      await expect(page.locator("#reviews").getByText("No reviews yet.")).toBeVisible();
      await expect(page.getByRole("link", { name: /^Rated / })).toHaveCount(0);
      await axe(page, "product page without reviews");
    });

    let orderId = "";
    await test.step("a shopper buys it through the checkout", async () => {
      await page.getByRole("button", { name: "Add to cart" }).click();
      await expect(page.getByText(/Added to your cart/)).toBeVisible();
      await page.goto("/cart");
      await page.getByRole("button", { name: "Continue to checkout" }).click();
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Country / region").selectOption("US");
      await page.getByLabel("First name").fill("Maya");
      await page.getByLabel("Last name").fill("Rahman");
      await page.getByLabel("Address", { exact: true }).fill("8 Orchard Lane");
      await page.getByLabel("City").fill("Springfield");
      await page.getByLabel("State / province").selectOption("Illinois");
      await page.getByLabel("Postal code").fill("62701");
      await page.getByLabel(new RegExp(courier)).check();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByLabel("Cash on delivery").check();
      await page.getByRole("button", { name: /Place order/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "You’re all set." })).toBeVisible();
      orderId = /\/orders\/([0-9a-f-]{36})/.exec(page.url())![1]!;
    });

    await test.step("the store ships it and marks it delivered", async () => {
      const order = await api.post<{ fulfillments: { id: string }[] }>(
        `/orders/${orderId}/fulfillments`,
        { notify_customer: false },
      );
      await api.post(`/orders/${orderId}/fulfillments/${order.fulfillments[0]!.id}/delivered`);
    });

    await test.step("five days later the cron emails a review request", async () => {
      const cron = () =>
        fetch(`${API}/api/v1/internal/cron/reviews`, {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        });
      // Delivered today: the request is planned for 5 days from now, nothing is sent.
      expect((await cron()).status).toBe(200);
      expect(sql(`SELECT status FROM reviews.review_requests WHERE order_id = '${orderId}'`)).toBe(
        "scheduled",
      );
      sql(
        `UPDATE fulfillments SET delivered_at = delivered_at - interval '6 days' WHERE order_id = '${orderId}'`,
      );
      expect((await cron()).status).toBe(200);
      expect(sql(`SELECT status FROM reviews.review_requests WHERE order_id = '${orderId}'`)).toBe(
        "sent",
      );
      // On the order's timeline. Development and CI only log emails ("not sent").
      const detail = await api.call<{ events: { message: string }[] }>("GET", `/orders/${orderId}`);
      expect(detail.events.map((e) => e.message)).toContainEqual(
        expect.stringMatching(
          new RegExp(`^Review request email (sent to ${email.replace(/[+.]/g, "\\$&")}|not sent)`),
        ),
      );
    });

    await test.step("the shopper writes a review from the email's link", async () => {
      const id = sql(`SELECT id FROM reviews.review_requests WHERE order_id = '${orderId}'`);
      await page.goto(`/reviews/write/${reviewToken(id)}`);
      await expect(page.getByRole("heading", { name: "Review your purchase" })).toBeVisible();
      await expect(page.getByText("Hi Maya, thank you for your order")).toBeVisible();
      const card = page.getByRole("region", { name: title });
      await expect(card.getByLabel("Name shown with your review")).toHaveValue("Maya R.");
      await axe(page, "write-a-review page");

      await card.locator("label").filter({ hasText: "5 stars, Excellent" }).click();
      await card.getByLabel("Title").fill("Beautiful grain");
      await card
        .getByLabel("Your review (optional)")
        .fill("Solid walnut, sanded smooth. Holds my keys and watch.");
      await card.locator('input[name="photos-picker"]').setInputFiles({
        name: "tray.png",
        mimeType: "image/png",
        buffer: png(400, 300, [120, 72, 40]),
      });
      await card.getByRole("button", { name: "Submit review" }).click();
      await expect(
        page.getByText("Thank you! Your review is now on the product page."),
      ).toBeVisible();
      expect(sql(`SELECT status FROM reviews.review_requests WHERE order_id = '${orderId}'`)).toBe(
        "completed",
      );
    });

    await test.step("it's published on the product page with stars", async () => {
      await expect(async () => {
        await page.goto(`/products/${handle}`);
        await expect(page.getByRole("link", { name: /Rated 5 out of 5 \(1 review\)/ })).toBeVisible(
          { timeout: 2000 },
        );
      }).toPass({ timeout: 30_000 });
      const review = page.locator("#reviews").getByRole("article").first();
      await expect(review).toContainText("Beautiful grain");
      await expect(review).toContainText("Maya R.");
      await expect(review).toContainText("Verified buyer");
      await expect(review.getByRole("img").first()).toBeVisible();
      await expect(page.locator("body")).not.toContainText(email);

      // Search engines get the rating too.
      const ld = await page
        .locator('script[type="application/ld+json"]')
        .evaluateAll((els) => els.map((e) => e.textContent ?? "").join("\n"));
      expect(ld).toContain('"aggregateRating"');
      expect(ld).toMatch(/"ratingValue":\s*"?5/);
      expect(ld).toMatch(/"reviewCount":\s*"?1/);
      await axe(page, "product page with a review");
    });

    await test.step("its card shows the stars", async () => {
      await page.goto(`/search?q=${encodeURIComponent(title)}`);
      const card = page.getByRole("listitem").filter({ hasText: title });
      await expect(card.getByRole("img", { name: "5 out of 5 stars" })).toBeVisible();
      await expect(card).toContainText("1 review");
      await axe(page, "search results with stars");
    });
  });
});
