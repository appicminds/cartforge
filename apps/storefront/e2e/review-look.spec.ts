import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";

/**
 * Reviews app, step 15 (docs/APPS.md §6.14): Settings → Look (rating icon, names, dates) on
 * the storefront, every review screen at 375 px, and the Google Shopping feed address.
 */
test.describe("review look and Google Shopping", () => {
  let api: CatalogApi;
  let handle = "";
  let allReviews = "";

  async function scan(page: Page, label: string) {
    const r = await new AxeBuilder({ page })
      .include("main")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
      label,
    ).toEqual([]);
  }
  const noSideways = async (page: Page, label: string) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      `${label}: no sideways scrolling at 375 px`,
    ).toBeLessThanOrEqual(0);

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    await api.post("/apps/reviews/install");
    const product = await api.post("/products", {
      title: `Paw Blanket ${RUN}`,
      price_minor: 3900,
      status: "active",
      inventory_quantity: 5,
    });
    handle = product.handle;
    await api.post("/reviews", {
      product_id: product.id,
      rating: 4,
      body: "Our dog sleeps on it every night.",
      author_name: `Sana Qureshi${RUN}`,
    });
    const view = await api.post<{ page: { handle: string } }>("/reviews/widgets/all_reviews");
    allReviews = `/pages/${view.page.handle}`;
    await api.patch("/apps/reviews/settings", {
      star_icon: "paw",
      name_format: "initials",
      date_format: "relative",
    });
  });

  test.afterAll(async () => {
    await api.patch("/apps/reviews/settings", {
      star_icon: "star",
      name_format: "full",
      date_format: "date",
      google_feed_enabled: false,
    });
  });

  test("the product page uses the store's icon, name and date format at 375 px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(async () => {
      await page.goto(`/products/${handle}?r=${Date.now()}`);
      await expect(page.getByText("S. Q.", { exact: true })).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.locator("body")).not.toContainText(`Qureshi${RUN}`);
    await expect(
      page
        .locator("time")
        .filter({ hasText: /^today$/ })
        .first(),
    ).toBeVisible();
    // The paw shape is the icon of every rating on the page.
    const icon = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--sf-review-icon"),
    );
    expect(decodeURIComponent(icon)).toContain("ellipse");
    await noSideways(page, "Product page");
    await scan(page, "Product page at 375 px");
  });

  test("the All reviews page works at 375 px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(allReviews);
    await expect(page.getByText("S. Q.", { exact: true }).first()).toBeVisible();
    await noSideways(page, "All reviews page");
    await scan(page, "All reviews page at 375 px");
  });

  test("the Google Shopping feed is there only while it's turned on", async ({ request }) => {
    expect((await request.get("/reviews/google-shopping.xml")).status()).toBe(404);
    await api.patch("/apps/reviews/settings", { google_feed_enabled: true });
    const res = await request.get("/reviews/google-shopping.xml");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/application\/xml/);
    const xml = await res.text();
    expect(xml).toContain("<version>2.3</version>");
    expect(xml).not.toContain("@example.com");
  });
});
