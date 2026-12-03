import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * WCAG 2.1 AA scans of every admin screen (PRD §5.2, FE-007, §30).
 * Each page is scanned in its loaded state, plus key open dialogs.
 */
async function scan(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const summary = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
  }));
  expect(summary, `${label}: accessibility violations`).toEqual([]);
}

/**
 * These scans need a product (rows, the product page, a stock row). A fresh database (CI)
 * has none, and this file runs first, so make one when the store is empty.
 */
async function ensureProduct(page: Page) {
  const me = await (await page.request.get("/api/v1/auth/me")).json();
  const storeId =
    (await page.evaluate(() => localStorage.getItem("cf:active-store"))) ??
    (me.data.stores as { store_id: string; store_status: string }[]).find(
      (s) => s.store_status === "active",
    )!.store_id;
  const csrf = (await page.context().cookies()).find((c) => c.name === "cf_csrf")!.value;
  const headers = { "X-Store-Id": storeId!, "X-CSRF-Token": csrf };
  const list = await page.request.get("/api/v1/products?page_size=1", { headers });
  if ((await list.json()).meta.total > 0) return;
  const res = await page.request.post("/api/v1/products", {
    headers,
    data: { title: "Accessibility sample", price_minor: 1500, inventory_quantity: 5 },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

async function firstProduct(page: Page) {
  await page.goto("/admin/products?sort=title&order=asc");
  await page.getByRole("row").nth(1).getByRole("link").first().click();
  await page.waitForURL(/\/admin\/products\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
}

test.describe("Accessibility (WCAG 2.1 AA)", () => {
  test("login", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in to your store" })).toBeVisible();
    await scan(page, "login");
  });

  test("home, products list, new product", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await ensureProduct(page);
    await expect(page.getByTestId("store-settings")).toBeVisible();
    await scan(page, "home");
    await page.goto("/admin/products");
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await scan(page, "products list");
    await page.getByRole("row").nth(1).getByRole("checkbox").check();
    await scan(page, "products list with bulk bar");
    await page.goto("/admin/products/new");
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
    await scan(page, "new product");
  });

  test("product detail and its dialogs", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await ensureProduct(page);
    await firstProduct(page);
    await scan(page, "product detail");
    await page.getByRole("button", { name: "Duplicate" }).click();
    await expect(page.getByRole("dialog", { name: "Duplicate product" })).toBeVisible();
    await scan(page, "duplicate dialog");
  });

  test("orders, order detail, checkout settings and shipping dialog", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await page.goto("/admin/orders");
    await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible();
    const first = page.getByRole("link", { name: /^#\d+/ }).first();
    await expect(first.or(page.getByText("No orders yet"))).toBeVisible();
    if (await first.isVisible()) {
      await scan(page, "orders list");
      await first.click();
      await expect(page.getByRole("heading", { level: 1, name: /^Order #/ })).toBeVisible();
      await scan(page, "order detail");
    } else {
      await expect(page.getByText("No orders yet")).toBeVisible();
      await scan(page, "orders empty");
    }
    await page.goto("/admin/settings/checkout");
    await expect(page.getByRole("button", { name: "Save settings" })).toBeVisible();
    await scan(page, "checkout settings");
    await page.getByRole("button", { name: "Add shipping option" }).click();
    await expect(page.getByRole("dialog", { name: "Add shipping option" })).toBeVisible();
    await scan(page, "shipping dialog");
  });

  test("inventory, categories, collections", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await ensureProduct(page);
    await page.goto("/admin/inventory");
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await scan(page, "inventory");
    await page
      .getByRole("button", { name: /^Adjust stock for/ })
      .first()
      .click();
    await expect(page.getByRole("dialog", { name: "Adjust stock" })).toBeVisible();
    await scan(page, "adjust stock dialog");
    await page.keyboard.press("Escape");
    await page.goto("/admin/categories");
    await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible();
    await scan(page, "categories");
    await page.goto("/admin/collections");
    await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
    await scan(page, "collections");
  });

  test("point of sale: registers, reports, staff PINs, sync flags, SMS, reorder", async ({
    page,
  }) => {
    await signIn(page, "admin@cartforge.test");
    for (const [path, heading] of [
      ["/admin/pos", "Registers"],
      ["/admin/pos/reports", "Reports"],
      ["/admin/inventory/reorder", "Reorder"],
      ["/admin/inventory/labels", "Barcode labels"],
      ["/admin/pos/staff", "Staff PINs"],
      ["/admin/pos/flags", "Sync flags"],
      ["/admin/settings/sms", "SMS"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await scan(page, path);
    }
    // Each report tab.
    await page.goto("/admin/pos/reports");
    for (const tab of ["Shifts & cash", "Online vs in store", "Tax"]) {
      await page.getByRole("tab", { name: tab }).click();
      await page.waitForLoadState("networkidle");
      await scan(page, `reports: ${tab}`);
    }
  });

  test("locations, location dialog, transfers", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await page.goto("/admin/settings/locations");
    await expect(page.getByRole("list", { name: "Locations" })).toBeVisible();
    await scan(page, "locations");
    await page.getByRole("button", { name: "Add location" }).click();
    await expect(page.getByRole("dialog", { name: "Add location" })).toBeVisible();
    await scan(page, "add location dialog");
    await page.keyboard.press("Escape");
    await page.goto("/admin/inventory/transfers");
    await expect(page.getByRole("heading", { name: "Transfers", level: 1 })).toBeVisible();
    await scan(page, "transfers");
  });
});

test.describe("Responsive (no horizontal page scroll at phone width)", () => {
  test.use({ viewport: { width: 375, height: 800 } });
  for (const path of [
    "/admin",
    "/admin/products",
    "/admin/products/new",
    "/admin/inventory",
    "/admin/categories",
    "/admin/collections",
    "/admin/settings/locations",
    "/admin/inventory/transfers",
    "/admin/pos",
    "/admin/pos/reports",
    "/admin/inventory/reorder",
    "/admin/inventory/labels",
    "/admin/pos/staff",
    "/admin/pos/flags",
    "/admin/settings/sms",
  ]) {
    test(path, async ({ page }) => {
      await signIn(page, "admin@cartforge.test");
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${path} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(0);
    });
  }
});
