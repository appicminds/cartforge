import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const RUN = `lo${Date.now().toString(36)}`;

/** POS-0 gate: add a shop, move stock into it, see stock per location, empty and archive it. */
test("locations: add a shop, transfer stock, view it there, archive it", async ({ page }) => {
  await signIn(page, "admin@cartforge.test");

  // A product with stock at the default location.
  await page.goto("/admin/products/new");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(`Kettle ${RUN}`);
  await page.getByLabel("Price", { exact: true }).fill("25");
  await page.getByLabel("SKU (stock keeping unit)").fill(`KET-${RUN}`);
  await page.getByLabel("Quantity", { exact: true }).fill("12");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Product created")).toBeVisible();

  // Settings → Locations: add the shop.
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Locations" })
    .click();
  await expect(page.getByRole("heading", { name: "Locations" })).toBeVisible();
  await page.getByRole("button", { name: "Add location" }).click();
  const add = page.getByRole("dialog", { name: "Add location" });
  await add.getByLabel("Name").fill(`Gulberg ${RUN}`);
  await add.getByLabel("Short code").fill("gul");
  await add.getByLabel("City").fill("Lahore");
  await add.getByLabel("Country code").fill("pk");
  await add.getByRole("button", { name: "Add location" }).click();
  await expect(page.getByText(`Gulberg ${RUN} added`)).toBeVisible();
  const shopRow = page.getByRole("listitem").filter({ hasText: `Gulberg ${RUN}` });
  await expect(shopRow).toContainText("Shop · Lahore, PK");
  await expect(shopRow).toContainText("0 units");

  // Inventory: move 5 kettles into the shop.
  await page.goto("/admin/inventory");
  await page.getByRole("button", { name: "Transfer stock" }).click();
  const transfer = page.getByRole("dialog", { name: "Transfer stock" });
  await transfer.getByLabel("To", { exact: true }).selectOption({ label: `Gulberg ${RUN}` });
  await transfer.getByRole("searchbox", { name: "Find products to transfer" }).fill(`KET-${RUN}`);
  await transfer.getByRole("button", { name: new RegExp(`Kettle ${RUN}.*12 available`) }).click();
  await transfer.getByLabel(`Quantity of Kettle ${RUN}`).fill("5");
  await transfer.getByRole("button", { name: "Move 5 units" }).click();
  await expect(page.getByText(new RegExp(`5 units moved to Gulberg ${RUN}`))).toBeVisible();

  // Stock at the shop, then at the default location.
  await page.getByRole("combobox", { name: "Location" }).selectOption({ label: `Gulberg ${RUN}` });
  await page.getByRole("searchbox", { name: "Search inventory" }).fill(`KET-${RUN}`);
  const row = page.getByRole("row", { name: new RegExp(`Kettle ${RUN}`) });
  await expect(row.getByRole("cell").nth(3)).toHaveText("5");
  await page.getByRole("combobox", { name: "Location" }).selectOption({ index: 0 });
  await expect(row.getByRole("cell").nth(3)).toHaveText("7");

  // History shows stock by location and the transfer movement.
  await row.getByRole("button", { name: `Stock history for Kettle ${RUN}` }).click();
  const byLocation = page.getByRole("region", { name: "Stock by location" });
  await expect(
    byLocation.getByRole("listitem").filter({ hasText: `Gulberg ${RUN}` }),
  ).toContainText("5 available");
  // One transfer = a movement out of the default location and one into the shop.
  const moves = page.getByRole("list", { name: "Stock movements" });
  await expect(moves).toContainText("Transferred out");
  await expect(moves).toContainText("Transferred in");
  await page.keyboard.press("Escape");

  // Transfer history.
  await page.getByRole("link", { name: "Transfer history" }).click();
  await expect(
    page.getByRole("list", { name: "Transfers" }).getByRole("listitem").first(),
  ).toContainText(`Gulberg ${RUN}`);

  // A location with stock can't be archived; move it back, then archive.
  await page.goto("/admin/settings/locations");
  await shopRow.getByRole("button", { name: `Actions for Gulberg ${RUN}` }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/still has stock/)).toBeVisible();

  await page.goto("/admin/inventory/transfers");
  await page.getByRole("button", { name: "Transfer stock" }).click();
  await transfer.getByLabel("From", { exact: true }).selectOption({ label: `Gulberg ${RUN}` });
  await transfer.getByLabel("To", { exact: true }).selectOption({ index: 1 });
  await transfer.getByRole("searchbox", { name: "Find products to transfer" }).fill(`KET-${RUN}`);
  await transfer.getByRole("button", { name: new RegExp(`Kettle ${RUN}.*5 available`) }).click();
  await transfer.getByLabel(`Quantity of Kettle ${RUN}`).fill("5");
  await transfer.getByRole("button", { name: "Move 5 units" }).click();
  await expect(page.getByText(/5 units moved/)).toBeVisible();

  await page.goto("/admin/settings/locations");
  await shopRow.getByRole("button", { name: `Actions for Gulberg ${RUN}` }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(`Gulberg ${RUN} archived`)).toBeVisible();
  await expect(shopRow).toHaveCount(0);
});
