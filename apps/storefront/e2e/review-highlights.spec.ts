import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";

/**
 * Reviews app, step 14 (docs/APPS.md §6.13): the Review highlights block in the product
 * details shows sentences the store picked from reviews.
 */
test.describe("review highlights", () => {
  let api: CatalogApi;
  let handle = "";

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    await api.post("/apps/reviews/install");
    const product = await api.post("/products", {
      title: `Cotton Throw ${RUN}`,
      price_minor: 5400,
      status: "active",
      inventory_quantity: 5,
    });
    handle = product.handle;
    const review = await api.post<{ id: string }>("/reviews", {
      product_id: product.id,
      rating: 5,
      body: "So soft. It's the first thing my guests ask about when they visit.",
      author_name: "Rania T.",
    });
    await api.post(`/reviews/${review.id}/highlights`, {
      text: "It's the first thing my guests ask about when they visit.",
    });
    // "Add to theme": above the buy button (left alone when it's there already).
    await api.post("/reviews/widgets/review_highlights");
  });

  test("the product page quotes the highlight next to the buy button", async ({ page }) => {
    await expect(async () => {
      await page.goto(`/products/${handle}?r=${Date.now()}`);
      await expect(page.getByRole("list", { name: "From our reviews" })).toBeVisible({
        timeout: 2000,
      });
    }).toPass({ timeout: 20_000 });
    const list = page.getByRole("list", { name: "From our reviews" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText("“It's the first thing my guests ask about when they visit.”");
    await expect(list).toContainText("Rania T.");
    await expect(list.getByRole("img", { name: "5 out of 5 stars" })).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa"]).analyze())
        .violations,
    ).toEqual([]);
  });
});
