import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * POS-1 gate (docs/POS.md §7): pair a register from the admin, sign in with a PIN, sell
 * online and offline (cash with change, card, wallet, split), come back online, and see
 * the orders and the shop's stock in the admin. Runs through the admin's address, where
 * /pos and /api share one origin as they do behind Caddy in production.
 */
const ADMIN = process.env.ADMIN_URL ?? "http://localhost:3000";
const RUN = `rg${Date.now().toString(36)}`;
const CODE = `R${RUN.slice(-5).toUpperCase()}`;
const PIN = "4826";

async function adminApi(request: APIRequestContext) {
  const login = await request.post(`${ADMIN}/api/v1/auth/login`, {
    data: { email: "admin@cartforge.test", password: "CartForge!dev1" },
  });
  expect(login.ok()).toBe(true);
  const me = (await login.json()).data;
  const storeId: string = me.stores.find(
    (s: { store_name: string }) => s.store_name === "Northwind Goods",
  ).store_id;
  const cookies = await request.storageState();
  const csrf = cookies.cookies.find((c) => c.name === "cf_csrf")!.value;
  const headers = { "X-Store-Id": storeId, "X-CSRF-Token": csrf };
  const call = async (method: "get" | "post" | "put", path: string, data?: object) => {
    const res = await request[method](`${ADMIN}/api/v1${path}`, { headers, data });
    expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
    return res.status() === 204 ? null : (await res.json()).data;
  };
  return { call, userId: me.id as string };
}

async function sell(page: Page, sku: string, times = 1) {
  const search = page.getByRole("searchbox", { name: "Search or scan" });
  for (let i = 0; i < times; i++) {
    await search.fill(sku);
    await search.press("Enter"); // what a barcode scanner does
  }
}

test("pair, sign in, sell online and offline, sync to the admin", async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(120_000);
  const { call, userId } = await adminApi(request);

  // Admin setup: a shop with stock, a register, a PIN.
  const product = await call("post", "/products", {
    title: `Masala chai ${RUN}`,
    price_minor: 25000,
    sku: `CHAI-${RUN}`,
    inventory_quantity: 20,
  });
  await call("post", `/products/${product.id}/publish`);
  const shop = await call("post", "/inventory/locations", { name: `Register shop ${RUN}` });
  const main = (await call("get", "/inventory/locations"))[0];
  await call("post", "/inventory/transfers", {
    from_location_id: main.id,
    to_location_id: shop.id,
    items: [{ variant_id: product.variants[0].id, quantity: 10 }],
  });
  await call("put", "/pos/staff", { user_id: userId, pin: PIN });

  // Admin UI: add the register and get a pairing code.
  await page.goto(`${ADMIN}/login`);
  await page.getByLabel("Email").fill("admin@cartforge.test");
  await page.getByLabel("Password").fill("CartForge!dev1");
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/admin/);
  await page.goto(`${ADMIN}/admin/pos`);
  await page.getByRole("button", { name: "Add register" }).first().click();
  const add = page.getByRole("dialog", { name: "Add register" });
  await add.getByLabel("Name").fill(`Counter ${RUN}`);
  await add.getByLabel("Code").fill(CODE);
  await add.getByLabel("Shop").selectOption({ label: `Register shop ${RUN}` });
  await add.getByLabel("JazzCash number").fill("03001234567");
  await add.getByRole("button", { name: "Add register" }).click();
  const pairDialog = page.getByRole("dialog", { name: `Pair a device with Counter ${RUN}` });
  const code = (await pairDialog.getByTestId("pairing-code").textContent())!.trim();
  expect(code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  await pairDialog.getByRole("button", { name: "Done" }).click();

  // The register, on its own page (a tablet in the shop).
  const reg = await context.newPage();
  await reg.goto(`${ADMIN}/pos`);
  await reg.getByLabel("Pairing code").fill(code.toLowerCase());
  await reg.getByLabel("Name this device").fill("Test tablet");
  await reg.getByRole("button", { name: "Pair this device" }).click();
  await reg.getByRole("listitem").filter({ hasText: "Adam Admin" }).click();
  await reg.getByLabel("PIN", { exact: true }).fill("0000");
  await reg.getByRole("button", { name: "Sign in" }).click();
  await expect(reg.getByText("That PIN isn't right.")).toBeVisible();
  await reg.getByLabel("PIN", { exact: true }).fill(PIN);
  await reg.getByRole("button", { name: "Sign in" }).click();
  await reg.getByLabel(/Cash in the drawer/).fill("5000");
  await reg.getByRole("button", { name: "Open shift" }).click();

  // Sale 1, online: 2 × Rs 250 by scanning the SKU, cash Rs 1,000 → change Rs 500.
  await expect(reg.getByRole("list", { name: "Product tiles" })).toContainText(
    `Masala chai ${RUN}`,
  );
  await sell(reg, `CHAI-${RUN}`, 2);
  await expect(reg.getByTestId("sale-total")).toHaveText(/500/);
  await reg.getByRole("button", { name: /^Charge/ }).click();
  const charge = reg.getByRole("dialog", { name: /^Charge/ });
  await charge.getByRole("button", { name: "Cash" }).click();
  await charge.getByLabel("Other amount").fill("1000");
  await charge.getByRole("button", { name: "Add" }).click();
  await expect(charge.getByTestId("change-due")).toHaveText(/Change.*500/);
  await charge.getByRole("button", { name: "Complete sale" }).click();
  const receipt = reg.getByRole("dialog", { name: /^Receipt/ });
  await expect(receipt.getByTestId("receipt")).toContainText(`Masala chai ${RUN}`);
  await expect(receipt.getByTestId("receipt")).toContainText("Change");
  await receipt.getByRole("button", { name: "New sale" }).click();
  await expect(reg.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });

  // The connection drops. Two more sales: split cash + card, and wallet.
  await context.setOffline(true);
  await expect(reg.getByText("Offline", { exact: true })).toBeVisible();
  await sell(reg, `CHAI-${RUN}`, 3);
  await reg.screenshot({ path: "test-results/register-sell-offline.png" });
  await reg.getByRole("button", { name: /^Charge/ }).click();
  await charge.getByRole("button", { name: "Cash" }).click();
  await charge.getByLabel("Other amount").fill("300");
  await charge.getByRole("button", { name: "Add" }).click();
  await charge.getByRole("button", { name: "Card" }).click();
  await charge.getByLabel("Slip or last 4 digits").fill("4242");
  await charge.getByRole("button", { name: "Card approved" }).click();
  await expect(charge).toContainText("Paid in full");
  await reg.screenshot({ path: "test-results/register-split-payment.png" });
  await charge.getByRole("button", { name: "Complete sale" }).click();
  await receipt.getByRole("button", { name: "New sale" }).click();

  await sell(reg, `CHAI-${RUN}`);
  await reg.getByRole("button", { name: /^Charge/ }).click();
  await charge.getByRole("button", { name: "Wallet / Raast" }).click();
  await expect(charge.getByTestId("wallet-details")).toContainText("03001234567");
  await charge.getByLabel("Transaction ID").fill("JC-777");
  await charge.getByRole("button", { name: "Payment received" }).click();
  await charge.getByRole("button", { name: "Complete sale" }).click();
  await receipt.getByRole("button", { name: "New sale" }).click();
  await expect(reg.getByTestId("pending")).toHaveText("2 waiting to sync");

  // Reload while offline: the register opens from the device and keeps the queue.
  await reg.reload();
  await reg.getByRole("listitem").filter({ hasText: "Adam Admin" }).click();
  await reg.getByLabel("PIN", { exact: true }).fill(PIN);
  await reg.getByRole("button", { name: "Sign in" }).click();
  await expect(reg.getByTestId("pending")).toHaveText("2 waiting to sync");

  // Back online: everything syncs.
  await context.setOffline(false);
  await reg.getByRole("button", { name: "Sync now" }).click();
  await expect(reg.getByTestId("pending")).toHaveText("All synced", { timeout: 30_000 });

  // Close the shift with the cash count: 5000 + 500 + 300 = 5800 expected.
  await reg.getByRole("button", { name: "Close shift" }).click();
  const close = reg.getByRole("dialog", { name: "Close shift" });
  await expect(close).toContainText("5,800");
  await close.getByLabel(/Cash counted/).fill("5800");
  await close.getByRole("button", { name: "Close shift" }).click();
  await expect(reg.getByTestId("shift-report")).toContainText("Difference");
  await reg.getByRole("button", { name: "Done" }).click();
  await expect(reg.getByRole("heading", { name: "Open a shift" })).toBeVisible();
  await expect(reg.getByTestId("pending")).toHaveText("All synced", { timeout: 30_000 });

  // The admin sees three POS orders and the shop's stock: 10 − 6 = 4.
  const orders = await call(
    "get",
    `/orders?source=pos&q=${encodeURIComponent(`Masala chai ${RUN}`)}`,
  );
  expect(orders).toHaveLength(3);
  const levels = await call("get", `/inventory/levels?variant_id=${product.variants[0].id}`);
  expect(levels.find((l: { location_id: string }) => l.location_id === shop.id).on_hand).toBe(4);

  await page.goto(`${ADMIN}/admin/orders?channel=pos`);
  await page
    .getByRole("row")
    .filter({ hasText: "Point of Sale" })
    .first()
    .getByRole("link")
    .click();
  await expect(page.getByTestId("order-pos")).toContainText(`Counter ${RUN}`);
  await expect(page.getByRole("list", { name: "Tenders" })).toBeVisible();

  await reg.screenshot({ path: "test-results/register-after-shift.png" });
});
