import { expect, test } from "@playwright/test";
import { adminApi, pairAndOpen, sell, setupShop } from "./helpers";

/**
 * POS-3: counting stock on the register with a scanner (offline too), and the admin asking
 * a register to refresh, with its health (app version, waiting count) shown in the admin.
 */
const RUN = `op${Date.now().toString(36)}`;
const CODE = `O${RUN.slice(-5).toUpperCase()}`;
const SKU = `CNT-${RUN}`;

test("count stock on the register, then refresh it from the admin", async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(120_000);
  const { call, userId } = await adminApi(request);
  const { shop, variantId } = await setupShop(call, userId, RUN, {
    title: `Jar ${RUN}`,
    sku: SKU,
    price_minor: 30000,
    stock: 6,
    code: CODE,
  });
  const reg = await pairAndOpen(page, call, shop.id, CODE);
  const level = async () =>
    (await call("get", `/inventory?location_id=${shop.id}&q=${SKU}`)).find(
      (r: { variant_id: string }) => r.variant_id === variantId,
    )?.on_hand;

  // Sell one, then count the shelf offline: 3 scans and a typed correction to 4.
  await sell(page, SKU);
  await page.getByRole("button", { name: /^Charge/ }).click();
  const charge = page.getByRole("dialog", { name: /^Charge/ });
  await charge.getByRole("button", { name: "Card" }).click();
  await charge.getByLabel("Slip or last 4 digits").fill("4242");
  await charge.getByRole("button", { name: "Card approved" }).click();
  await charge.getByRole("button", { name: "Complete sale" }).click();
  await page
    .getByRole("dialog", { name: /^Receipt/ })
    .getByRole("button", { name: "New sale" })
    .click();
  await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });
  await context.setOffline(true);
  await page.getByRole("button", { name: "Count stock" }).click();
  const dialog = page.getByRole("dialog", { name: "Count stock" });
  const scan = dialog.getByRole("searchbox", { name: "Scan or search an item to count" });
  for (let i = 0; i < 3; i++) {
    await scan.fill(SKU);
    await scan.press("Enter");
  }
  const counted = dialog.getByLabel(`Counted, Jar ${RUN}`);
  await expect(counted).toHaveValue("3");
  await expect(dialog.getByText("Register shows 5 · -2")).toBeVisible();
  await counted.fill("4");
  await dialog.getByLabel("Note (optional)").fill("Front shelf");
  await dialog.getByRole("button", { name: "Save count" }).click();
  await expect(page.getByText("Count saved for 1 item.")).toBeVisible();
  await expect(page.getByTestId("pending")).toContainText("waiting to sync");

  // Back online: the count reaches the server and sets the shop's stock.
  await context.setOffline(false);
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });
  await expect.poll(level, { timeout: 10_000 }).toBe(4);

  // Health in the admin, then a refresh request picked up at the next sync.
  const health = (await call("get", `/pos/registers/${reg.id}`)).devices[0];
  expect(health).toMatchObject({ app_version: "pos-4", pending_events: 0 });
  await call("post", `/pos/devices/${health.id}/refresh`);
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText(/were refreshed from the admin/)).toBeVisible({ timeout: 20_000 });
  expect((await call("get", `/pos/registers/${reg.id}`)).devices[0].refresh_requested_at).toBe(
    null,
  );
  await page.getByRole("button", { name: "Restart now" }).click();
  await expect(page.getByText(/were refreshed from the admin/)).toBeHidden();
});
