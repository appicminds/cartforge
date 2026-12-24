import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";

/**
 * Reviews app, step 12 (docs/APPS.md §6.11): the store's extra questions on the product
 * page's review form, the answers on the review, and "% recommend" with a scale's average.
 */
test.describe("extra questions on the review form", () => {
  let api: CatalogApi;
  let before: Record<string, unknown> = {};
  let handle = "";
  const made: string[] = [];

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
      auto_publish_min_rating: 1,
    });
    const product = await api.post("/products", {
      title: `Wool Jumper ${RUN}`,
      price_minor: 8900,
      status: "active",
      inventory_quantity: 5,
    });
    handle = product.handle;
    // A clean slate: only one yes-or-no question per store.
    for (const a of await api.call<{ id: string }[]>("GET", "/reviews/attributes"))
      await api.call("DELETE", `/reviews/attributes/${a.id}`);
    const add = async (body: object) => {
      const list = await api.post<{ id: string }[]>("/reviews/attributes", {
        ...body,
        product_ids: [product.id],
      });
      made.push(list.at(-1)!.id);
    };
    await add({
      kind: "recommend",
      question: "Would you recommend this product?",
      required: true,
    });
    await add({
      kind: "scale",
      question: "How does it fit?",
      labels: ["Runs small", "A little small", "True to size", "A little big", "Runs big"],
    });
  });

  test.afterAll(async () => {
    for (const id of made) await api.call("DELETE", `/reviews/attributes/${id}`).catch(() => {});
    await api.patch("/apps/reviews/settings", before);
  });

  test("a shopper answers them, and they show on the review and in the summary", async ({
    page,
  }) => {
    await page.goto(`/products/${handle}`);
    const section = page.locator("#reviews");
    await section.getByRole("button", { name: "Write a review" }).click();
    const form = section.getByRole("region", { name: "Write a review" });

    const recommend = form.getByRole("group", { name: "Would you recommend this product?" });
    const fit = form.getByRole("group", { name: "How does it fit? (optional)" });
    await expect(recommend).toBeVisible();
    await expect(fit.getByRole("radio")).toHaveCount(5);
    expect(
      (await new AxeBuilder({ page }).include("#reviews").withTags(["wcag2a", "wcag2aa"]).analyze())
        .violations,
    ).toEqual([]);

    // Required: asked again until answered.
    await form.locator("label").filter({ hasText: "5 stars, Excellent" }).click();
    await form.getByLabel("Name shown with your review").fill("Jo P.");
    await form.getByLabel("Email").fill(`attr+${RUN}@example.com`);
    await form.getByRole("button", { name: "Submit review" }).click();
    await expect(recommend.getByText("Please answer this question")).toBeVisible();

    await recommend.getByText("Yes", { exact: true }).click();
    await expect(recommend.getByText("Please answer this question")).toHaveCount(0);
    await fit.getByText("True to size").click();
    await expect(fit.getByRole("radio", { name: "True to size" })).toBeChecked();
    await page.waitForTimeout(3000); // quicker than a person types: held for approval
    await form.getByRole("button", { name: "Submit review" }).click();
    await expect(form.getByRole("status")).toHaveText(/Your review is now on this page/);

    await expect(async () => {
      await page.reload();
      await expect(page.locator("#reviews").getByText("Jo P.")).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    const review = page.locator("#reviews").getByRole("article", { name: "Review by Jo P." });
    await expect(review.getByText("Recommends this product")).toBeVisible();
    await expect(review.getByText("True to size")).toBeVisible();
    await expect(page.locator("#reviews")).toContainText("100% would recommend this product");
    await expect(
      page
        .locator("#reviews")
        .getByRole("img", { name: /How does it fit\? On average: True to size/ }),
    ).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).include("#reviews").withTags(["wcag2a", "wcag2aa"]).analyze())
        .violations,
    ).toEqual([]);
  });
});
