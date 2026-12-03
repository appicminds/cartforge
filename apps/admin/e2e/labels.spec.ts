import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const RUN = `lb${Date.now().toString(36)}`;

/** POS-4: barcode labels for the register, one per item in stock to start with. */
test("barcode labels: find a product, choose copies, a sheet of scannable labels", async ({
  page,
}) => {
  await signIn(page, "admin@cartforge.test");
  await page.goto("/admin/products/new");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(`Mug ${RUN}`);
  await page.getByLabel("Price", { exact: true }).fill("12.50");
  await page.getByLabel("SKU (stock keeping unit)").fill(`MUG-${RUN}`);
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Product created")).toBeVisible();

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Barcode labels" })
    .click();
  await expect(page.getByRole("heading", { name: "Barcode labels", level: 1 })).toBeVisible();
  await page.getByRole("searchbox", { name: "Find products" }).fill(`MUG-${RUN}`);
  await page.getByRole("button", { name: `Add Mug ${RUN}` }).click();

  // One label per item in stock, each with the SKU as a Code 128 barcode and the price.
  const sheet = page.getByTestId("label-sheet");
  await expect(sheet.getByTestId("label")).toHaveCount(3);
  await expect(sheet.getByRole("img", { name: `Barcode MUG-${RUN}` }).first()).toBeVisible();
  await expect(sheet.getByText("$12.50").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Print 3 labels" })).toBeEnabled();

  await page.getByLabel(`Copies, Mug ${RUN}`).fill("5");
  await expect(sheet.getByTestId("label")).toHaveCount(5);
  await page.getByLabel("Show the price").uncheck();
  await expect(sheet.getByText("$12.50")).toHaveCount(0);
  await page.getByLabel("Label size").selectOption({ label: "Label printer roll, 50 × 30 mm" });
  await expect(page.getByRole("button", { name: "Print 5 labels" })).toBeEnabled();

  const a11y = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(a11y.violations.map((v) => v.id)).toEqual([]);
});
