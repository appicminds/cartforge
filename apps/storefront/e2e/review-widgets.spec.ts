import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { ThemeData } from "@cartforge/theme-engine";
import { CatalogApi, RUN } from "./catalog-api";

/**
 * Reviews app, step 11 (docs/APPS.md §6.4): widgets added from the app's gallery show on
 * the storefront: the carousel and rating badge on the home page, the popup, the All
 * reviews page, and Helpful and Report on reviews. The theme is put back afterwards, so
 * other tests don't meet the popup.
 */
test.describe("review widgets", () => {
  let api: CatalogApi;
  let liveId = "";
  let before: ThemeData;
  let handle = "";
  let page_ = "";
  const author = `Widget fan ${RUN}`;

  const scan = async (page: Page, label: string) =>
    expect(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.map(
        (v) => `${v.id}: ${v.nodes[0]?.html}`,
      ),
      label,
    ).toEqual([]);

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    await api.post("/apps/reviews/install");
    liveId = (await api.call<{ id: string; role: string }[]>("GET", "/themes")).find(
      (t) => t.role === "live",
    )!.id;
    before = (await api.call<{ data: ThemeData }>("GET", `/themes/${liveId}`)).data;

    const p = await api.post("/products", {
      title: `Widget Lamp ${RUN}`,
      price_minor: 3000,
      status: "active",
    });
    handle = p.handle;
    for (const [i, rating] of [5, 4].entries())
      await api.post("/reviews", {
        product_id: p.id,
        rating,
        title: `Widget review ${i + 1}`,
        body: `A lamp review, number ${i + 1}.`,
        author_name: i === 0 ? author : `Other ${RUN}`,
        author_email: `widget${i}-${RUN}@example.com`,
      });

    // As the merchant would from Settings → Look → Widgets.
    for (const w of ["reviews_carousel", "reviews_badge", "reviews_popup", "all_reviews"])
      await api.post(`/reviews/widgets/${w}`);
    const view = await api.call<{ page: { handle: string } }>("GET", "/reviews/widgets");
    page_ = `/pages/${view.page.handle}`;
  });

  test.afterAll(async () => {
    await api.put(`/themes/${liveId}/data`, { data: before });
    await api.post(`/themes/${liveId}/publish`);
  });

  test("home: the carousel and the rating badge, which opens the All reviews page", async ({
    page,
  }) => {
    await page.goto("/");
    const carousel = page.locator('[data-cf-type="reviews_carousel"]');
    await expect(carousel.getByRole("heading", { name: "What our customers say" })).toBeVisible();
    await expect(carousel.getByRole("listitem").first()).toBeVisible();
    await expect(carousel).toContainText(/reviews/);

    const badge = page.getByRole("link", {
      name: /^Rated [\d.]+ out of 5 from \d+ reviews?\. See all reviews$/,
    });
    await expect(badge).toBeVisible();
    await scan(page, "Home with widgets");
    await badge.click();
    await expect(page).toHaveURL(new RegExp(`${page_}$`));

    const all = page.locator('[data-cf-type="all_reviews"]');
    await expect(all.getByRole("heading", { name: "What our customers say" })).toBeVisible();
    await expect(all).toContainText(/Based on \d+ reviews?/);
    await all.getByLabel("Sort by").selectOption("oldest");
    await all.getByLabel("Sort by").selectOption("newest");
    await expect(all.getByRole("list", { name: "Reviews" })).not.toHaveAttribute("aria-busy");
    const mine = all.getByRole("article", { name: `Review by ${author}` });
    await expect(mine).toBeVisible();
    // Store-wide reviews name their product.
    await expect(mine.getByRole("link", { name: `Review of Widget Lamp ${RUN}` })).toBeVisible();
    await scan(page, "All reviews page");
  });

  test("Helpful counts once, and Report asks why, then says thanks", async ({ page }) => {
    await page.goto(`/products/${handle}`);
    const review = page.locator("#reviews").getByRole("article", { name: `Review by ${author}` });
    await review.getByRole("button", { name: "Helpful" }).click();
    await expect(review.getByRole("button", { name: "You found this helpful" })).toBeDisabled();
    await expect(review).toContainText("1 person found this helpful");

    await review.getByRole("button", { name: "Report" }).click();
    const why = review.getByRole("group", { name: "Why are you reporting this review?" });
    await why.getByLabel("It isn't about this product").check();
    await scan(page, "Report form");
    await why.getByRole("button", { name: "Send report" }).click();
    await expect(review.getByText("Thanks, we'll look into this review.")).toBeVisible();
    await expect(review.getByText("Reported", { exact: true })).toBeVisible();

    // Both stay after a reload (this browser remembers), and the vote isn't counted twice.
    await page.reload();
    const again = page.locator("#reviews").getByRole("article", { name: `Review by ${author}` });
    await expect(again.getByRole("button", { name: "You found this helpful" })).toBeDisabled();
    await expect(again.getByText("Reported", { exact: true })).toBeVisible();
  });

  test("the popup comes in after a few seconds, and stays away once closed", async ({ page }) => {
    await page.goto(page_);
    const popup = page.getByRole("complementary", { name: "A customer review" });
    await expect(popup).toBeVisible({ timeout: 15_000 });
    await expect(popup.getByRole("link", { name: /^See / })).toBeVisible();
    await scan(page, "Review popup");
    await popup.getByRole("button", { name: "Close review popup" }).click();
    await expect(popup).toHaveCount(0);
    await page.goto("/");
    await page.waitForTimeout(9_000);
    await expect(popup).toHaveCount(0);
  });
});
