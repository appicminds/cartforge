import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** Shared by the register specs. They run through the admin's address (see register.spec). */
export const ADMIN = process.env.ADMIN_URL ?? "http://localhost:3000";
export const PIN = "4826";

/** Signed-in admin API calls for setting up a test (products, shops, registers, PINs). */
export async function adminApi(request: APIRequestContext) {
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
  const call = async (
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    data?: object,
  ) => {
    const res = await request[method](`${ADMIN}/api/v1${path}`, { headers, data });
    expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
    return res.status() === 204 ? null : (await res.json()).data;
  };
  return { call, userId: me.id as string };
}

/** Scans a code: what a barcode scanner does (types it, then Enter). */
export async function sell(page: Page, sku: string, times = 1) {
  const search = page.getByRole("searchbox", { name: "Search or scan" });
  for (let i = 0; i < times; i++) {
    await search.fill(sku);
    await search.press("Enter");
  }
}

/** A product with stock moved into a new shop, a register there, and the admin's PIN. */
export async function setupShop(
  call: Awaited<ReturnType<typeof adminApi>>["call"],
  userId: string,
  run: string,
  opts: { title: string; sku: string; price_minor: number; stock: number; code: string },
) {
  const product = await call("post", "/products", {
    title: opts.title,
    price_minor: opts.price_minor,
    sku: opts.sku,
    inventory_quantity: opts.stock * 2,
  });
  await call("post", `/products/${product.id}/publish`);
  const shop = await call("post", "/inventory/locations", { name: `Shop ${run}` });
  const main = (await call("get", "/inventory/locations"))[0];
  await call("post", "/inventory/transfers", {
    from_location_id: main.id,
    to_location_id: shop.id,
    items: [{ variant_id: product.variants[0].id, quantity: opts.stock }],
  });
  await call("put", "/pos/staff", { user_id: userId, pin: PIN });
  return { product, shop, variantId: product.variants[0].id as string };
}

/** Pairs the register page with a new register and signs in with the PIN. */
export async function pairAndOpen(
  page: Page,
  call: Awaited<ReturnType<typeof adminApi>>["call"],
  shopId: string,
  code: string,
  float = "1000",
  staff: { name: string; pin: string } = { name: "Adam Admin", pin: PIN },
  registerOpts: Record<string, unknown> = {},
) {
  const reg = await call("post", "/pos/registers", {
    name: `Till ${code}`,
    location_id: shopId,
    code,
    ...registerOpts,
  });
  const pairing = await call("post", `/pos/registers/${reg.id}/pairing-code`);
  await page.goto(`${ADMIN}/pos`);
  await page.getByLabel("Pairing code").fill(pairing.code);
  await page.getByRole("button", { name: "Pair this device" }).click();
  await page.getByRole("listitem").filter({ hasText: staff.name }).click();
  await page.getByLabel("PIN", { exact: true }).fill(staff.pin);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel(/Cash in the drawer/).fill(float);
  await page.getByRole("button", { name: "Open shift" }).click();
  return reg;
}
