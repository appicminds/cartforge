import { expect, test } from "@playwright/test";
import { adminApi, pairAndOpen, sell, setupShop } from "./helpers";

/**
 * POS-2: a sale to a new phone-only customer, then a return of part of it with no
 * connection (the register finds its own sale), synced to the admin.
 */
const RUN = `rt${Date.now().toString(36)}`;
const CODE = `T${RUN.slice(-5).toUpperCase()}`;

test("customer at the till, and an offline return of this register's sale", async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(120_000);
  const { call, userId } = await adminApi(request);
  const sku = `TEA-${RUN}`;
  const { shop, variantId } = await setupShop(call, userId, RUN, {
    title: `Green tea ${RUN}`,
    sku,
    price_minor: 300,
    stock: 6,
    code: CODE,
  });
  await pairAndOpen(page, call, shop.id, CODE);

  // A new customer with only a phone number.
  const phone = `0301 ${String(Date.now()).slice(-7)}`;
  await page.getByRole("button", { name: "Add a customer" }).click();
  const who = page.getByRole("dialog", { name: "Customer" });
  await who.getByRole("button", { name: "New customer" }).click();
  await who.getByLabel("Name").fill("Sana");
  await who.getByLabel("Phone").fill(phone);
  await who.getByRole("button", { name: "Add to the sale" }).click();
  await expect(page.getByRole("button", { name: "Customer: Sana" })).toBeVisible();

  // Sell 3 in cash.
  await sell(page, sku, 3);
  await page.getByRole("button", { name: /^Charge/ }).click();
  const charge = page.getByRole("dialog", { name: /^Charge/ });
  await charge.getByRole("button", { name: "Cash" }).click();
  await charge.getByRole("button", { name: /^Exact/ }).click();
  await charge.getByRole("button", { name: "Complete sale" }).click();
  const receiptDialog = page.getByRole("dialog", { name: /^Receipt/ });
  await expect(receiptDialog.getByTestId("receipt")).toContainText("Customer: Sana");
  const receipt = (await receiptDialog.getByRole("heading").first().textContent())!
    .replace("Receipt ", "")
    .trim();
  await receiptDialog.getByRole("button", { name: "New sale" }).click();
  await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });

  // No connection: return 1 of the 3, cash back, off the receipt from this register.
  await context.setOffline(true);
  await page.getByRole("button", { name: "Return" }).click();
  const ret = page.getByRole("dialog", { name: "Return" });
  await ret.getByLabel("Receipt or order number").fill(receipt);
  await ret.getByRole("button", { name: "Find" }).click();
  await expect(ret).toContainText("from this register (offline)");
  await ret.getByRole("button", { name: `One more Green tea ${RUN}` }).click();
  await ret.getByLabel("Reason").fill("Wrong flavour");
  await ret.getByRole("button", { name: /^Refund/ }).click();
  const done = page.getByRole("dialog", { name: /given$/ });
  await expect(done.getByTestId("return-receipt")).toContainText(`For sale ${receipt}`);
  await done.getByRole("button", { name: "Done" }).click();
  await expect(page.getByTestId("pending")).toHaveText("1 waiting to sync");

  // Back online: the return reaches the admin; stock is back on the shop's shelf.
  await context.setOffline(false);
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 30_000 });
  const [order] = await call(
    "get",
    `/orders?source=pos&q=${encodeURIComponent(`Green tea ${RUN}`)}`,
  );
  expect(order.payment_status).toBe("partially_refunded");
  const detail = await call("get", `/orders/${order.id}`);
  expect(detail.refunds).toEqual([
    expect.objectContaining({ amount_minor: 300, reason: "Wrong flavour" }),
  ]);
  const customers = await call(
    "get",
    `/customers?q=${encodeURIComponent(phone.replace(/\D/g, ""))}`,
  );
  expect(customers).toEqual([
    expect.objectContaining({ name: "Sana", email: null, orders_count: 1 }),
  ]);
  const levels = await call("get", `/inventory/levels?variant_id=${variantId}`);
  expect(levels.find((l: { location_id: string }) => l.location_id === shop.id).on_hand).toBe(4);
});
