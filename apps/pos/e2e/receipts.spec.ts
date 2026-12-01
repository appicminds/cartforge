import { expect, test } from "@playwright/test";
import { adminApi, pairAndOpen, sell, setupShop } from "./helpers";

/**
 * POS-2: the receipt carries a scannable barcode; WhatsApp opens with the receipt link; a
 * text message goes out through the store's SMS provider once the sale has synced.
 */
const RUN = `rc${Date.now().toString(36)}`;
const CODE = `K${RUN.slice(-5).toUpperCase()}`;

test("barcode, WhatsApp link and a texted receipt", async ({ page, request }) => {
  test.setTimeout(120_000);
  const { call, userId } = await adminApi(request);
  const sku = `JAM-${RUN}`;
  const { shop } = await setupShop(call, userId, RUN, {
    title: `Jam ${RUN}`,
    sku,
    price_minor: 450,
    stock: 5,
    code: CODE,
  });
  await call("put", "/settings/sms", { provider: "log", sender: "ShopsYard" });
  try {
    await pairAndOpen(page, call, shop.id, CODE);
    await sell(page, sku);
    await page.getByRole("button", { name: /^Charge/ }).click();
    const charge = page.getByRole("dialog", { name: /^Charge/ });
    await charge.getByRole("button", { name: "Cash" }).click();
    await charge.getByRole("button", { name: /^Exact/ }).click();
    await charge.getByRole("button", { name: "Complete sale" }).click();

    const dialog = page.getByRole("dialog", { name: /^Receipt/ });
    const receipt = (await dialog.getByRole("heading").first().textContent())!
      .replace("Receipt ", "")
      .trim();
    await expect(dialog.getByRole("img", { name: `Barcode ${receipt}` })).toBeVisible();

    // WhatsApp: opens the chat with the number in international form and the link.
    await dialog.getByLabel("Phone or email for the receipt").fill("+92 300 1234567");
    // Capture the link instead of opening WhatsApp (no outside calls from tests).
    await page.evaluate(() => {
      window.open = ((u: string) => {
        (window as unknown as { __opened: string }).__opened = u;
        return null;
      }) as typeof window.open;
    });
    await dialog.getByRole("button", { name: "WhatsApp" }).click();
    const url = new URL(
      await page.evaluate(() => (window as unknown as { __opened: string }).__opened),
    );
    expect(url.host).toBe("wa.me");
    expect(url.pathname).toBe("/923001234567");
    expect(url.searchParams.get("text")).toMatch(/\/receipt\/[0-9a-f-]{36}\?key=/);

    // Text message, sent by the server after the sale syncs.
    await dialog.getByRole("button", { name: "Text" }).click();
    await expect(dialog.getByRole("status")).toContainText("+92 300 1234567");
    await dialog.getByRole("button", { name: "New sale" }).click();
    await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });
    const [order] = await call("get", `/orders?source=pos&q=${encodeURIComponent(`Jam ${RUN}`)}`);
    const detail = await call("get", `/orders/${order.id}`);
    expect(detail.events.map((e: { message: string }) => e.message)).toContain(
      "Receipt texted to +92 300 1234567",
    );
  } finally {
    await call("put", "/settings/sms", { provider: "log", sender: "x", enabled: false });
  }
});
