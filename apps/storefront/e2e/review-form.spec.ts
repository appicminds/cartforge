import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";

/**
 * Reviews app, step 5 (docs/APPS.md §3.4): "Write a review" on the product page.
 * Spam rules and the thank-you code are covered by the API tests.
 */
test.describe("write a review on the product page", () => {
  let api: CatalogApi;
  let before: Record<string, unknown> = {};
  let handle = "";
  const title = `Linen Throw ${RUN}`;

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    const app = await api.post<{ settings: Record<string, unknown> | null }>(
      "/apps/reviews/install",
    );
    before = {
      storefront_form: app.settings?.storefront_form ?? "off",
      auto_publish_min_rating: app.settings?.auto_publish_min_rating ?? 4,
    };
    await api.patch("/apps/reviews/settings", {
      storefront_form: "anyone",
      auto_publish_min_rating: 4,
    });
    handle = (
      await api.post("/products", {
        title,
        price_minor: 4500,
        status: "active",
        inventory_quantity: 5,
      })
    ).handle;
  });

  test.afterAll(async () => {
    await api.patch("/apps/reviews/settings", before);
  });

  test("a shopper writes a review that shows on the page", async ({ page }) => {
    await page.goto(`/products/${handle}`);
    const section = page.locator("#reviews");
    await expect(section.getByText("No reviews yet.")).toBeVisible();
    await section.getByRole("button", { name: "Write a review" }).click();

    const form = section.getByRole("region", { name: "Write a review" });
    await expect(form).toBeFocused();
    await expect(form.getByLabel("Email")).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).include("#reviews").withTags(["wcag2a", "wcag2aa"]).analyze())
        .violations,
    ).toEqual([]);

    // Required fields first.
    await form.getByRole("button", { name: "Submit review" }).click();
    await expect(form.getByText("Choose a star rating")).toBeVisible();
    await expect(form.getByText("Enter a valid email address")).toBeVisible();

    await form.locator("label").filter({ hasText: "5 stars, Excellent" }).click();
    await form.getByLabel("Title").fill("So soft");
    await form.getByLabel("Your review (optional)").fill("Light, warm and washes well.");
    await form.getByLabel("Name shown with your review").fill("Sara M.");
    await form.getByLabel("Email").fill(`shopper+${RUN}@example.com`);
    await page.waitForTimeout(3000); // quicker than a person types: held for approval
    await form.getByRole("button", { name: "Submit review" }).click();
    await expect(form.getByRole("status")).toHaveText(/Your review is now on this page/);

    await expect(async () => {
      await page.reload();
      await expect(page.locator("#reviews").getByText("Light, warm and washes well.")).toBeVisible({
        timeout: 2000,
      });
    }).toPass({ timeout: 20_000 });
    await expect(page.locator("#reviews").getByText("Sara M.")).toBeVisible();
  });

  test("customers-only form asks shoppers to sign in", async ({ page }) => {
    await api.patch("/apps/reviews/settings", { storefront_form: "customers" });
    await expect(async () => {
      await page.goto(`/products/${handle}`);
      await page.locator("#reviews").getByRole("button", { name: "Write a review" }).click();
      await expect(page.getByRole("heading", { name: "Sign in to write a review" })).toBeVisible({
        timeout: 2000,
      });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/account/login?next=${encodeURIComponent(`/products/${handle}?review=1`)}`,
    );
  });

  test("the button is hidden while the form is off", async ({ page }) => {
    await api.patch("/apps/reviews/settings", { storefront_form: "off" });
    await expect(async () => {
      await page.goto(`/products/${handle}`);
      await expect(page.locator("#reviews").getByText("Sara M.")).toBeVisible({ timeout: 2000 });
      await expect(page.getByRole("button", { name: "Write a review" })).toHaveCount(0);
    }).toPass({ timeout: 20_000 });
  });
});
