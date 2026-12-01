import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const RUN = `csv${Date.now().toString(36)}`;
const CSV = `Handle,Title,Option1 Name,Option1 Value,Variant SKU,Variant Inventory Tracker,Variant Inventory Qty,Variant Price,Status
${RUN}-tee,Tee ${RUN},Size,S,${RUN}-S,shopify,3,20.00,active
${RUN}-tee,,,M,${RUN}-M,shopify,1,20.00,
`;

test("products: import a Shopify CSV with a preview, then export", async ({ page }) => {
  await signIn(page, "admin@cartforge.test");
  await page.goto("/admin/products");
  await page.getByRole("button", { name: "Import" }).click();
  const dialog = page.getByRole("dialog", { name: "Import products" });
  await dialog.getByLabel("CSV file").setInputFiles({
    name: "products.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV),
  });
  await expect(dialog.getByText("Shopify export")).toBeVisible();
  await expect(dialog.getByText(`Tee ${RUN}`)).toBeVisible();
  await expect(dialog.getByText("2 variants · Active")).toBeVisible();
  await dialog.getByRole("button", { name: "Import 1 product" }).click();
  await expect(dialog.getByText("Import finished")).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole("list", { name: "Import results" })).toContainText("1Added");
  await dialog.getByRole("button", { name: "Done" }).click();

  // Importing the same file again: it's recognised as already in the store.
  await page.getByRole("button", { name: "Import" }).click();
  await dialog.getByLabel("CSV file").setInputFiles({
    name: "products.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV),
  });
  await expect(dialog.getByText("Already in store")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Nothing to import" })).toBeDisabled();
  await dialog.getByLabel(/Update products that already exist/).check();
  await expect(dialog.getByRole("button", { name: "Import 1 product" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Choose another file" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  expect((await download).suggestedFilename()).toMatch(/^products_export_\d{4}-\d{2}-\d{2}\.csv$/);
});

test("a file without known columns is explained", async ({ page }) => {
  await signIn(page, "admin@cartforge.test");
  await page.goto("/admin/customers");
  await page.getByRole("button", { name: "Import" }).click();
  const dialog = page.getByRole("dialog", { name: "Import customers" });
  await dialog.getByLabel("CSV file").setInputFiles({
    name: "x.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Foo,Bar\n1,2\n"),
  });
  await expect(dialog.getByText(/None of the columns were recognised/)).toBeVisible();
});
