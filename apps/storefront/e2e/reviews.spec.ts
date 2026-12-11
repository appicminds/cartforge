import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { addReviewsToTheme, type ThemeData } from "@cartforge/theme-engine";
import { CatalogApi, RUN } from "./catalog-api";

/** Reviews app on the storefront (docs/APPS.md §3.4): stars, reviews section, cards. */
test.describe("product reviews", () => {
  let handle: string;
  const title = `Reviewed Vase ${RUN}`;

  test.beforeAll(async () => {
    const api = await CatalogApi.login();
    await api.post("/apps/reviews/install");
    // The live theme has the review pieces (themes made before the app may not).
    const live = (await api.call<{ id: string; role: string }[]>("GET", "/themes")).find(
      (t) => t.role === "live",
    )!;
    const theme = await api.call<{ data: ThemeData; has_unpublished_changes: boolean }>(
      "GET",
      `/themes/${live.id}`,
    );
    const data = addReviewsToTheme(theme.data);
    if (data) {
      await api.put(`/themes/${live.id}/data`, { data });
      await api.post(`/themes/${live.id}/publish`);
    }

    const p = await api.post("/products", { title, price_minor: 2500, status: "active" });
    handle = p.handle;
    const day = 86400_000;
    const ratings = [5, 5, 4, 5, 3, 4, 1];
    for (const [i, rating] of ratings.entries())
      await api.post("/reviews", {
        product_id: p.id,
        rating,
        title: `Review ${i + 1}`,
        body: `Review number ${i + 1} of the vase.`,
        author_name: `Shopper ${i + 1}`,
        author_email: `shopper${i + 1}@example.com`,
        submitted_at: new Date(Date.now() - (i + 1) * day).toISOString(),
      });
  });

  test("stars under the title, a reviews section with filters and more, stars on cards", async ({
    page,
  }) => {
    await page.goto(`/products/${handle}`);
    // 27 / 7 = 3.86 → "3.9"
    const stars = page.getByRole("link", { name: /Rated 3\.9 out of 5 \(7 reviews\)/ });
    await expect(stars).toBeVisible();
    await stars.click();
    await expect(page).toHaveURL(/#reviews$/);

    const section = page.locator("#reviews");
    await expect(section.getByRole("heading", { name: "Customer reviews" })).toBeVisible();
    await expect(section).toContainText("Based on 7 reviews");
    const list = section.getByRole("list", { name: "Reviews" });
    await expect(list.getByRole("article")).toHaveCount(5);
    await expect(list.getByRole("article").first()).toContainText("Shopper 1");
    // Private fields never reach shoppers.
    await expect(page.locator("body")).not.toContainText("@example.com");

    await section.getByRole("button", { name: "Show more reviews" }).click();
    await expect(list.getByRole("article")).toHaveCount(7);
    await expect(section.getByRole("button", { name: "Show more reviews" })).toHaveCount(0);

    // A star bar filters; pressing it again shows all.
    await section.getByRole("button", { name: "1 star, 1 review" }).click();
    await expect(list.getByRole("article")).toHaveCount(1);
    await expect(list).toContainText("Shopper 7");
    await section.getByRole("button", { name: "Show all" }).click();
    await expect(list.getByRole("article")).toHaveCount(5);

    await section.getByLabel("Sort by").selectOption("lowest");
    await expect(list.getByRole("article").first()).toContainText("Shopper 7");

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);

    await page.goto(`/search?q=${encodeURIComponent(title)}`);
    const card = page.getByRole("listitem").filter({ hasText: title });
    await expect(card.getByRole("img", { name: "3.9 out of 5 stars" })).toBeVisible();
    await expect(card).toContainText("7 reviews");
  });
});
