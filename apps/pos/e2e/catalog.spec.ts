import { expect, test } from "@playwright/test";
import { adminApi, pairAndOpen, setupShop } from "./helpers";

/**
 * POS-2: products by collection, picking an option, and a store discount code applied by
 * the register itself, recorded on the order in the admin.
 */
const RUN = `ct${Date.now().toString(36)}`;
const CODE = `C${RUN.slice(-5).toUpperCase()}`;
const PROMO = `TILL${RUN.slice(-4).toUpperCase()}`;

test("collection tab, option picker and a store discount code", async ({ page, request }) => {
  test.setTimeout(120_000);
  const { call, userId } = await adminApi(request);
  const { product, shop } = await setupShop(call, userId, RUN, {
    title: `Kurta ${RUN}`,
    sku: `KUR-${RUN}`,
    price_minor: 200000,
    stock: 4,
    code: CODE,
  });
  const withSizes = await call("put", `/products/${product.id}/options`, {
    options: [{ name: "Size", values: ["S", "M"] }],
  });
  const medium = withSizes.variants.find((v: { title: string }) => v.title === "M");
  await call("post", "/inventory/adjustments", {
    variant_id: medium.id,
    location_id: shop.id,
    mode: "set",
    quantity: 3,
    reason: "received",
  });
  const col = await call("post", "/collections", { title: `Eid ${RUN}`, status: "active" });
  await call("put", `/collections/${col.id}/products`, { product_ids: [product.id] });
  await call("post", "/discounts", {
    title: `Till promo ${RUN}`,
    method: "code",
    code: PROMO,
    kind: "order",
    value_type: "percent",
    value: 1000,
  });

  await pairAndOpen(page, call, shop.id, CODE);

  // Collection tab, then one tile for the product with its two sizes.
  await page.getByRole("tab", { name: `Eid ${RUN}` }).click();
  await page.getByRole("button", { name: `Kurta ${RUN}, 2 options` }).click();
  await page
    .getByRole("dialog", { name: `Kurta ${RUN}` })
    .getByRole("button", { name: /^M/ })
    .click();
  await expect(page.getByRole("list", { name: "Sale items" })).toContainText(`Kurta ${RUN} — M`);

  // The store's code, typed in lower case.
  await page.getByRole("button", { name: "Discount" }).click();
  const disc = page.getByRole("dialog", { name: "Discount" });
  await disc.getByLabel("Discount code").fill(PROMO.toLowerCase());
  await disc.getByRole("button", { name: "Apply" }).click();
  const totals = page.getByLabel("Totals");
  await expect(totals).toContainText(`Code ${PROMO}`);
  await expect(page.getByTestId("sale-total")).toHaveText(/1,800/);

  await page.getByRole("button", { name: /^Charge/ }).click();
  const charge = page.getByRole("dialog", { name: /^Charge/ });
  await charge.getByRole("button", { name: "Cash" }).click();
  await charge.getByRole("button", { name: /^Exact/ }).click();
  await charge.getByRole("button", { name: "Complete sale" }).click();
  await page
    .getByRole("dialog", { name: /^Receipt/ })
    .getByRole("button", { name: "New sale" })
    .click();
  await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });

  const [order] = await call("get", `/orders?source=pos&q=${encodeURIComponent(`Kurta ${RUN}`)}`);
  const detail = await call("get", `/orders/${order.id}`);
  expect(detail.discounts).toEqual([expect.objectContaining({ code: PROMO, amount_minor: 20000 })]);
  expect(detail.totals.total_minor).toBe(180000);
});
