import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { CatalogApi, RUN, STORE } from "./catalog-api";
import { sql } from "./settings";

/**
 * Reviews app, polish after step 15 (docs/APPS.md §6.15): "With photos" and "Verified buyers"
 * filters on the product page, the form's stars in the store's icon, and a preview of how the
 * shopper's name will show.
 */
test.describe("review filters and form polish", () => {
  let api: CatalogApi;
  let handle = "";
  let before: Record<string, unknown> = {};

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    const app = await api.post<{ settings: Record<string, unknown> | null }>(
      "/apps/reviews/install",
    );
    before = {
      storefront_form: app.settings?.storefront_form ?? "off",
      name_format: app.settings?.name_format ?? "full",
      star_icon: app.settings?.star_icon ?? "star",
    };
    await api.patch("/apps/reviews/settings", {
      storefront_form: "anyone",
      name_format: "first_initial",
      star_icon: "heart",
    });
    const product = await api.post("/products", {
      title: `Chew Rope ${RUN}`,
      price_minor: 1200,
      status: "active",
      inventory_quantity: 5,
    });
    handle = product.handle;
    const add = async (rating: number, author_name: string, body: string) =>
      (
        await api.post<{ id: string }>("/reviews", {
          product_id: product.id,
          rating,
          author_name,
          body,
        })
      ).id;
    const photo = await add(5, "Nadia Rahman", "Survived a week with our terrier.");
    const buyer = await add(4, "Omar Farooq", "Good size for a big dog.");
    await add(3, "Lena Park", "Frayed after a few days.");

    // One review with a photo, one by a verified buyer.
    sql(`UPDATE reviews.reviews SET verified = true WHERE id = '${buyer}'`);
    sql(`WITH a AS (
        INSERT INTO media_assets (id, store_id, storage_driver, storage_key, url, mime_type,
          size_bytes, checksum_sha256, origin, status, created_at, updated_at)
        VALUES (gen_random_uuid(), '${STORE}', 'local', 'reviews/rope-${RUN}.png',
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'image/png', 68, encode(sha256('rope-${RUN}'::bytea), 'hex'), 'review', 'ready', now(), now())
        RETURNING id)
      INSERT INTO reviews.review_media (id, store_id, review_id, media_asset_id, position, created_at)
      SELECT gen_random_uuid(), '${STORE}', '${photo}', a.id, 0, now() FROM a`);
  });

  test.afterAll(async () => {
    await api.patch("/apps/reviews/settings", before);
  });

  test("shoppers narrow reviews to photos or verified buyers", async ({ page }) => {
    await expect(async () => {
      await page.goto(`/products/${handle}?r=${Date.now()}`);
      await expect(page.getByRole("button", { name: "With photos" })).toBeVisible({
        timeout: 2000,
      });
    }).toPass({ timeout: 20_000 });
    const section = page.locator("#reviews");
    const reviews = section.getByRole("list", { name: "Reviews" }).getByRole("article");
    await expect(reviews).toHaveCount(3);
    const photos = section.getByRole("button", { name: "With photos" });
    const buyers = section.getByRole("button", { name: "Verified buyers" });
    await expect(photos).toHaveAttribute("aria-pressed", "false");

    await photos.click();
    await expect(photos).toHaveAttribute("aria-pressed", "true");
    await expect(section.getByText("1 review with photos")).toBeVisible();
    await expect(reviews).toHaveCount(1);
    await expect(reviews.first()).toContainText("Survived a week");

    await photos.click();
    await buyers.click();
    await expect(section.getByText("1 review by verified buyers")).toBeVisible();
    await expect(reviews.first()).toContainText("Good size");

    // Filters add up; nothing matches both.
    await photos.click();
    await expect(section.getByText("No reviews match yet.")).toBeVisible();
    await section.getByRole("button", { name: "Show all" }).click();
    await expect(reviews).toHaveCount(3);
    await expect(photos).toHaveAttribute("aria-pressed", "false");
    await expect(buyers).toHaveAttribute("aria-pressed", "false");

    const r = await new AxeBuilder({ page })
      .include("#reviews")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });

  test("the form uses the store's icon and previews the shown name", async ({ page }) => {
    await page.goto(`/products/${handle}`);
    const section = page.locator("#reviews");
    await section.getByRole("button", { name: "Write a review" }).click();
    const form = section.getByRole("region", { name: "Write a review" });

    // The rating picker draws the heart, like the reviews above it.
    const mask = await form
      .locator(".sf-stars span")
      .first()
      .evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage);
    expect(decodeURIComponent(mask)).toContain("M12 20.5");
    await form.locator("label").filter({ hasText: "4 stars, Very good" }).click();
    await expect(form.getByRole("radio", { name: "4 stars, Very good" })).toBeChecked();

    await form.getByLabel("Name shown with your review").fill("Hamza Tariq");
    await expect(
      form.getByText("Shows as “Hamza T.”. Your email address is never shown."),
    ).toBeVisible();
  });
});
