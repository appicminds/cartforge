import { expect, test } from "@playwright/test";
import { PIN, adminApi, pairAndOpen, sell, setupShop } from "./helpers";

/**
 * POS-2: a cashier who can't discount alone gets a manager's PIN for it; a sale is held
 * and resumed; another is voided with a reason. Managers see both in the admin.
 */
const RUN = `ap${Date.now().toString(36)}`;
const CODE = `A${RUN.slice(-5).toUpperCase()}`;
const CASHIER_PIN = "7351";

test("manager approval, held sale, voided sale", async ({ page, request }) => {
  test.setTimeout(120_000);
  const { call, userId } = await adminApi(request);
  const sku = `SOAP-${RUN}`;
  const { shop } = await setupShop(call, userId, RUN, {
    title: `Soap ${RUN}`,
    sku,
    price_minor: 1000,
    stock: 10,
    code: CODE,
  });
  // A seeded team member becomes a POS cashier for this test (put back afterwards).
  const team = await call("get", "/staff");
  const omar = team.members.find((m: { email: string }) => m.email === "orders@cartforge.test");
  const cashier = team.roles.find((r: { key: string }) => r.key === "pos_cashier");
  const before = omar.role.id;
  await call("patch", `/staff/members/${omar.membership_id}`, { role_id: cashier.id });
  try {
    await call("put", "/pos/staff", { user_id: omar.user_id, pin: CASHIER_PIN });
    await pairAndOpen(page, call, shop.id, CODE, "1000", { name: omar.name, pin: CASHIER_PIN });

    // 50% off needs a manager: Adam approves with his PIN.
    await sell(page, sku, 2);
    await page.getByRole("button", { name: "Discount" }).click();
    const disc = page.getByRole("dialog", { name: "Discount" });
    await disc.getByRole("tab", { name: "Percent" }).click();
    await disc.getByLabel("Discount", { exact: true }).fill("50");
    await disc.getByRole("button", { name: "Apply" }).click();
    const approve = page.getByRole("dialog", { name: "Manager approval" });
    await approve.getByRole("button", { name: "Adam Admin" }).click();
    await approve.getByLabel("Manager PIN").fill("0000");
    await approve.getByRole("button", { name: "Approve" }).click();
    await expect(approve).toContainText("That PIN isn't right.");
    await approve.getByLabel("Manager PIN").fill(PIN);
    await approve.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByTestId("sale-total")).toHaveText(/10\.00/);

    // Hold it, serve someone else, and void their sale.
    await page.getByRole("button", { name: "Hold" }).click();
    await expect(page.getByRole("button", { name: "Held (1)" })).toBeVisible();
    await sell(page, sku);
    await page.getByRole("button", { name: "Clear" }).click();
    const voidDialog = page.getByRole("dialog", { name: "Void this sale?" });
    await voidDialog.getByRole("button", { name: "Wrong items scanned" }).click();
    await voidDialog.getByRole("button", { name: "Void sale" }).click();
    await expect(page.getByText("Tap a product or scan a barcode.")).toBeVisible();

    // Back to the held sale, discount and all.
    await page.getByRole("button", { name: "Held (1)" }).click();
    await page
      .getByRole("dialog", { name: "Held sales" })
      .getByRole("button", { name: "Resume" })
      .click();
    await expect(page.getByTestId("sale-total")).toHaveText(/10\.00/);
    await expect(page.getByRole("button", { name: /^Held/ })).toHaveCount(0);

    await expect(page.getByTestId("pending")).toHaveText("All synced", { timeout: 20_000 });
    const activity = await call("get", "/pos/activity");
    expect(activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "discount_approved",
          staff: omar.name,
          approved_by: "Adam Admin",
          amount_minor: 1000,
        }),
        expect.objectContaining({
          action: "void_sale",
          staff: omar.name,
          reason: "Wrong items scanned",
          items: 1,
        }),
      ]),
    );
  } finally {
    await call("patch", `/staff/members/${omar.membership_id}`, { role_id: before });
    await call("delete", `/pos/staff/${omar.user_id}`);
  }
});
