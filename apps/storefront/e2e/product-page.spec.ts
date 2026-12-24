import { expect, test } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";

/**
 * Foundry's product page (Figma "Silsila — Botanical Check Border"), seen through a
 * preview of a fresh Foundry theme so the store's live theme isn't changed.
 */
test("Foundry product page: highlights, savings, swatches, low stock, notify me, cash on delivery", async ({
  page,
}) => {
  const api = await CatalogApi.login();
  const p = await api.post("/products", {
    title: `Check Border Suit ${RUN}`,
    status: "active",
    price_minor: 2700,
    description_html: "<ul><li>Straight-cut printed shirt</li></ul>",
  });
  await api.patch(`/products/${p.id}`, {
    tags: ["Bestseller", "spec:Stitched", "spec:Cotton cambric", "caption:Model wears size S"],
  });
  await api.put(`/products/${p.id}/options`, {
    options: [
      { name: "Colour", values: ["Ivory", "Navy"] },
      { name: "Size", values: ["S", "M", "XL"] },
    ],
    confirm_removals: true,
  });
  const detail = await api.call<{ handle: string; variants: { id: string; title: string }[] }>(
    "GET",
    `/products/${p.id}`,
  );
  await api.patch(`/products/${p.id}/variants`, {
    variant_ids: detail.variants.map((v) => v.id),
    set: { price_minor: 2700, compare_at_minor: 6000, inventory_tracking: true },
  });
  for (const v of detail.variants) {
    const qty = v.title.endsWith("/ S") ? 3 : v.title.endsWith("/ M") ? 20 : 0;
    if (qty)
      await api.post("/inventory/adjustments", {
        variant_id: v.id,
        mode: "set",
        quantity: qty,
        reason: "received",
      });
  }

  const theme = await api.post<{ id: string }>("/themes", { preset: "foundry" });
  try {
    const { token } = await api.post<{ token: string }>(`/themes/${theme.id}/preview-link`);
    await page.goto(`/products/${detail.handle}?theme_preview=${encodeURIComponent(token)}`);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Check Border Suit ${RUN}`);
    // Highlights come from "spec:" tags.
    const chips = page.getByRole("list", { name: "Highlights" });
    await expect(chips.getByRole("listitem")).toHaveText(["Cotton cambric", "Stitched"]);
    await expect(page.getByText(/You save .*\(55%\)/)).toBeVisible();

    // Colours are swatches (named radios); sizes are buttons with sold-out ones marked.
    await expect(page.getByRole("radio", { name: "Navy" })).toBeAttached();
    // Nothing is chosen at first: the shopper picks a colour and a size.
    await page.locator("label[title='Ivory']").click();
    await page.getByText("S", { exact: true }).first().click();
    const stock = page.getByTestId("stock-notice");
    await expect(stock).toContainText("Only 3 left in size S");
    await expect(stock).toContainText("XL sold out");

    await stock.getByRole("button", { name: "Notify me when it's back" }).click();
    await stock.getByLabel(/We'll email you/).fill(`shopper-${RUN}@example.com`);
    await stock.getByRole("button", { name: "Notify me", exact: true }).click();
    await expect(stock.getByRole("status")).toHaveText("Thanks — we'll email you when it's back.");

    // Cash on delivery first, then quantity and Add to cart; tiles and open details.
    const buyNow = page.getByRole("button", { name: /Buy it now · Cash on Delivery/ });
    await expect(buyNow).toContainText("pay when it arrives");
    await expect(page.getByRole("button", { name: "Add to cart" })).toBeVisible();
    await expect(page.getByTestId("features").getByRole("listitem")).toHaveCount(4);
    await expect(page.locator("details", { hasText: "Product details" })).toHaveAttribute(
      "open",
      "",
    );
    await expect(page.getByText("Straight-cut printed shirt")).toBeVisible();

    // The sticky bar's Buy now keeps the store's label on one line (phones show "Buy it now").
    await page.mouse.wheel(0, 3000);
    const sticky = page.getByTestId("sticky-buy-now");
    await expect(sticky).toHaveText("Buy it now · Cash on Delivery");
    const lineHeight = await sticky.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    const box = (await sticky.locator("span").first().boundingBox())!;
    expect(box.height).toBeLessThan(lineHeight * 1.5);
    await page.mouse.wheel(0, -3000);
    await expect(page.locator("[data-sticky-buy]")).toHaveAttribute("data-open", "false");

    await buyNow.click();
    await page.waitForURL(/\/checkout/);
  } finally {
    await api.call("DELETE", `/themes/${theme.id}`);
  }
});
