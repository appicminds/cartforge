import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { CatalogApi, RUN, STORE } from "./catalog-api";
import { png } from "./png";
import { emailTrackToken, reviewToken as token, sql } from "./settings";

/**
 * Reviews app, step 4 (docs/APPS.md §3.3): the write-a-review page a review-request
 * email links to, and unsubscribing. The cron that sends the email is covered by
 * the API tests; here a sent request is put in the database directly.
 */

const API = process.env.API_URL ?? "http://localhost:4000";

test.describe("write a review from the email link", () => {
  let api: CatalogApi;
  let checkoutBefore: Record<string, unknown>;
  let minRatingBefore = 4;
  let link = "";
  let requestId = "";
  const lamp = `Reading Lamp ${RUN}`;
  const mug = `Stoneware Mug ${RUN}`;
  let lampHandle = "";

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    const app = await api.post<{ settings: { auto_publish_min_rating: number } | null }>(
      "/apps/reviews/install",
    );
    minRatingBefore = app.settings?.auto_publish_min_rating ?? 4;
    await api.patch("/apps/reviews/settings", { auto_publish_min_rating: 4 });
    checkoutBefore = await api.call<Record<string, unknown>>("GET", "/settings/checkout");
    await api.call("PUT", "/settings/checkout", {
      ...checkoutBefore,
      cod_enabled: true,
      terms_required: false,
      custom_fields: [],
    });
    const ship = await api.post("/shipping-methods", {
      name: `Review courier ${RUN}`,
      price_minor: 0,
      countries: [],
    });

    const variants: string[] = [];
    for (const title of [lamp, mug]) {
      const p = await api.post<{ handle: string; variants: { id: string }[] }>("/products", {
        title,
        price_minor: 2000,
        status: "active",
        inventory_quantity: 10,
      });
      if (title === lamp) lampHandle = p.handle;
      variants.push(p.variants[0]!.id);
    }

    // A real order through the storefront checkout.
    const sf = async (method: string, path: string, body?: unknown, cart?: string) => {
      const res = await fetch(`${API}/api/v1/storefront${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          "x-store-id": STORE,
          ...(cart && { "x-cart-token": cart }),
          ...(path.endsWith("/complete") && { "idempotency-key": `rv-${RUN}` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
      return ((await res.json()) as { data: Record<string, unknown> }).data;
    };
    const cart = (await sf("POST", "/cart")).token as string;
    for (const v of variants) await sf("POST", "/cart/lines", { variant_id: v, quantity: 1 }, cart);
    await sf("POST", "/checkout", undefined, cart);
    await sf(
      "PATCH",
      "/checkout",
      {
        email: `reviewer+${RUN}@example.com`,
        shipping_address: {
          first_name: "Ayesha",
          last_name: "Khan",
          address1: "12 Garden Road",
          city: "Springfield",
          region: "IL",
          postal_code: "62701",
          country: "US",
        },
        shipping_method_id: ship.id,
        payment_method: "cod",
      },
      cart,
    );
    const orderId = (await sf("POST", "/checkout/complete", {}, cart)).order_id as string;
    await api.post(`/orders/${orderId}/fulfillments`, { notify_customer: false });

    // The request as the cron leaves it once the email went out.
    const id = sql(`
      INSERT INTO reviews.review_requests (id, store_id, order_id, email, status, trigger, due_at,
        sent_at, expires_at, created_at, updated_at)
      VALUES (gen_random_uuid(), '${STORE}', '${orderId}', 'reviewer+${RUN}@example.com', 'sent',
        'shipped', now(), now(), now() + interval '90 days', now(), now())
      RETURNING id`);
    requestId = id;
    link = `/reviews/write/${token(id)}`;
  });

  test.afterAll(async () => {
    await api.call("PUT", "/settings/checkout", checkoutBefore);
    await api.patch("/apps/reviews/settings", { auto_publish_min_rating: minRatingBefore });
  });

  test("reviews each product with stars, text and a photo, then edits one", async ({ page }) => {
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Review your order" })).toBeVisible();
    await expect(page.getByText("Hi Ayesha, thank you for your order")).toBeVisible();
    await expect(page.getByText("0 of 2 reviewed")).toBeVisible();

    const first = page.getByRole("region", { name: lamp });
    await expect(first.getByLabel("Name shown with your review")).toHaveValue("Ayesha K.");
    expect(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations,
    ).toEqual([]);

    // Stars are required.
    await first.getByRole("button", { name: "Submit review" }).click();
    await expect(first.getByRole("alert")).toContainText("Please check the highlighted fields.");
    await expect(first.getByText("Choose a star rating")).toBeVisible();

    await first.locator("label").filter({ hasText: "5 stars, Excellent" }).click();
    await expect(first.getByRole("radio", { name: "5 stars, Excellent" })).toBeChecked();
    await first.getByLabel("Title").fill("Perfect for reading");
    await first.getByLabel("Your review (optional)").fill("Soft, warm light and a sturdy base.");
    await first
      .locator('input[name="photos-picker"]')
      .setInputFiles([
        { name: "lamp.png", mimeType: "image/png", buffer: png(320, 240, [194, 65, 12]) },
      ]);
    await expect(first.getByRole("img", { name: "New photo 1" })).toBeVisible();
    await first.getByRole("button", { name: "Submit review" }).click();
    await expect(first.getByRole("status")).toHaveText(
      "Thank you! Your review is now on the product page.",
    );
    await expect(first.getByText("Published")).toBeVisible();

    // The next product opens by itself; a low rating waits for approval.
    const second = page.getByRole("region", { name: mug });
    await second.locator("label").filter({ hasText: "2 stars, Fair" }).click();
    await second.getByRole("button", { name: "Submit review" }).click();
    await expect(second.getByRole("status")).toHaveText(
      "Thank you! Your review will appear once the store has approved it.",
    );
    await expect(page.getByText("2 of 2 reviewed")).toBeVisible();

    // Shown on the product page as a verified buyer, with the photo.
    await page.goto(`/products/${lampHandle}`);
    const section = page.locator("#reviews");
    await expect(section.getByRole("article").first()).toContainText("Perfect for reading");
    await expect(section.getByRole("article").first()).toContainText("Verified buyer");
    await expect(section.getByRole("article").first().getByRole("img").first()).toBeVisible();

    // The same link edits the review.
    await page.goto(link);
    await first.getByRole("button", { name: `Edit your review of ${lamp}` }).click();
    await expect(first.getByLabel("Title")).toHaveValue("Perfect for reading");
    await expect(first.getByRole("img", { name: "Photo 1" })).toBeVisible();
    await first.getByRole("button", { name: "Remove photo 1" }).click();
    await first.getByLabel("Title").fill("Great for reading");
    await first.getByRole("button", { name: "Save changes" }).click();
    await expect(first.getByRole("status")).toContainText("Thank you!");
    await page.reload();
    await first.getByRole("button", { name: `Edit your review of ${lamp}` }).click();
    await expect(first.getByLabel("Title")).toHaveValue("Great for reading");
    await expect(first.getByRole("img", { name: "Photo 1" })).toHaveCount(0);
  });

  test("unsubscribes after asking, and refuses unknown links", async ({ page }) => {
    await page.goto(link.replace("/write/", "/unsubscribe/"));
    await expect(page.getByRole("heading", { name: "Stop review emails?" })).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations,
    ).toEqual([]);
    await page.getByRole("button", { name: "Unsubscribe" }).click();
    await expect(page.getByRole("heading", { name: "You're unsubscribed" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "You're unsubscribed" })).toBeVisible();

    await page.goto(`/reviews/write/${"A".repeat(22)}.${"B".repeat(22)}`);
    await expect(page.getByRole("heading", { name: "This review link has expired" })).toBeVisible();
    await page.goto("/reviews/write/not-a-token");
    await expect(page.getByRole("heading", { name: "This review link has expired" })).toBeVisible();
  });

  test("the email's button and picture are counted, and only lead to the review page", async ({
    page,
    request,
  }) => {
    const events = (kind: string) =>
      sql(
        `SELECT count(*) FROM reviews.review_email_events WHERE request_id = '${requestId}' AND kind = '${kind}'`,
      );
    const t = emailTrackToken(requestId, "reminder");

    const pixel = await request.get(`/e/o/${t}`);
    expect(pixel.status()).toBe(200);
    expect(pixel.headers()["content-type"]).toBe("image/gif");
    await request.get(`/e/o/${t}`);
    expect(events("opened")).toBe("1");

    await page.goto(`/e/c/${t}`);
    await expect(page).toHaveURL(new RegExp(`${link}$`));
    expect(events("clicked")).toBe("1");

    // A made-up token is not counted and goes to the home page.
    await page.goto(`/e/c/${"A".repeat(23)}.${"B".repeat(22)}`);
    await expect(page).toHaveURL(/\/$/);
    expect(events("clicked")).toBe("1");
  });
});
