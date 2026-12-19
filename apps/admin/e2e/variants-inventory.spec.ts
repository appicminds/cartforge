import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const RUN = `vi${Date.now().toString(36)}`;

async function createSimple(
  page: Page,
  title: string,
  fields: { price?: string; sku?: string; qty?: string; threshold?: string },
) {
  await page.goto("/admin/products/new");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  if (fields.price) await page.getByLabel("Price", { exact: true }).fill(fields.price);
  if (fields.sku) await page.getByLabel("SKU (stock keeping unit)").fill(fields.sku);
  if (fields.qty) await page.getByLabel("Quantity", { exact: true }).fill(fields.qty);
  if (fields.threshold) await page.getByLabel("Low-stock alert at").fill(fields.threshold);
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Product created")).toBeVisible();
  await page.waitForURL(/\/admin\/products\/[0-9a-f-]{36}$/);
}

const variantsTable = (page: Page) => page.getByRole("table", { name: "Variants" });

test.describe("Variants and inventory (Sprint 3)", () => {
  test("simple product: SKU, starting stock, adjust and history", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await createSimple(page, `Mug ${RUN}`, {
      price: "12",
      sku: `MUG-${RUN}`,
      qty: "6",
      threshold: "2",
    });
    await expect(page.getByTestId("stock-on-hand")).toHaveText("6");

    await page.getByRole("button", { name: "Adjust stock" }).click();
    const dialog = page.getByRole("dialog", { name: "Adjust stock" });
    await dialog.getByRole("tab", { name: "Set counted quantity" }).click();
    await dialog.getByLabel("Counted quantity").fill("10");
    await expect(dialog.getByText("10", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Stock updated/)).toBeVisible();
    await expect(page.getByTestId("stock-on-hand")).toHaveText("10");

    await page.getByRole("button", { name: "History" }).click();
    const history = page.getByRole("list", { name: "Stock movements" });
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await expect(history.getByRole("listitem").first()).toContainText("Correction (count)");
    await expect(history.getByRole("listitem").first()).toContainText("+4");
    await expect(history.getByRole("listitem").nth(1)).toContainText("Initial stock");
    await page.keyboard.press("Escape");

    // The Activity card records the same history, plus product changes.
    const activity = page.getByRole("list", { name: "Product activity" });
    await expect(activity.getByRole("listitem").first()).toContainText(
      "Stock correction: +4 (6 → 10)",
    );
    await expect(activity).toContainText("Created the product");
  });

  test("options on an existing product: add, type prices, rename, remove — one Save", async ({
    page,
  }) => {
    await signIn(page, "admin@cartforge.test");
    await createSimple(page, `Hoodie ${RUN}`, { price: "40", sku: `HOOD-${RUN}`, qty: "6" });

    await page.getByRole("button", { name: "Add options like size or color" }).click();
    await page.getByLabel("Option name").fill("Size");
    await page.getByLabel("Add a value to Size").fill("S");
    await page.getByLabel("Add a value to Size").fill("M");
    await page.getByLabel("Add a value to Size").fill("L");
    await page.getByRole("button", { name: "Done" }).click();
    // Folded into a line of chips; the table shows the three variants before saving.
    await expect(page.getByRole("button", { name: "Edit Size" })).toContainText("SML");
    const table = variantsTable(page);
    await expect(table.getByRole("row")).toHaveCount(4);
    // The simple product's SKU, price and stock stay on the first variant.
    const sRow = table.getByRole("row", { name: /\bS\b/ });
    await expect(sRow).toContainText(`HOOD-${RUN}`);
    await expect(sRow.getByLabel("Price for S")).toHaveValue("40.00");
    await expect(sRow.getByLabel("Available for S")).toHaveValue("6");
    await expect(table.getByLabel("Price for M")).toHaveValue("40.00");

    await table.getByLabel("Price for M").fill("45");
    await table.getByLabel("Available for L").fill("3");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Product saved").last()).toBeVisible();
    await expect(page.getByText("Variable — has options")).toBeVisible();
    await expect(table.getByLabel("Price for M")).toHaveValue("45.00");
    await expect(table.getByLabel("Available for L")).toHaveValue("3");

    // Edit one variant in its dialog (saved with the product).
    await page.getByRole("button", { name: "Actions for M" }).click();
    await page.getByRole("menuitem", { name: "Edit variant" }).click();
    const edit = page.getByRole("dialog", { name: "M" });
    await edit.getByLabel("SKU").fill(`HOOD-M-${RUN}`);
    await edit.getByRole("button", { name: "Done" }).click();

    // Bulk-edit prices for every variant.
    await page.getByLabel("Select all variants").check();
    await page.getByRole("button", { name: "Bulk actions" }).click();
    await page.getByRole("menuitem", { name: "Edit prices" }).click();
    const bulk = page.getByRole("dialog", { name: "Edit price" });
    await bulk.getByLabel("Apply Price to all").fill("38");
    await bulk.getByRole("button", { name: "Apply to all" }).click();
    await bulk.getByRole("button", { name: "Done" }).click();

    // Rename a value in place: the variant (and its stock) is kept.
    await page.getByRole("button", { name: "Edit Size" }).click();
    await page.getByLabel("Value 3").fill("Large");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Product saved").last()).toBeVisible();
    await expect(table.getByLabel("Available for Large")).toHaveValue("3");
    await expect(table.getByRole("row", { name: /\bM\b/ })).toContainText(`HOOD-M-${RUN}`);
    for (const t of ["S", "M", "Large"])
      await expect(table.getByLabel(`Price for ${t}`)).toHaveValue("38.00");

    // Removing a value asks first, when saving.
    await page.getByRole("button", { name: "Edit Size" }).click();
    await page.getByRole("button", { name: "Remove Large" }).click();
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Remove 1 variant?" });
    await expect(confirm).toContainText("Large · 3 in stock");
    await confirm.getByRole("button", { name: "Remove and save" }).click();
    await expect(page.getByText("Product saved").last()).toBeVisible();
    await expect(table.getByRole("row")).toHaveCount(3);

    // List shows the variable product with variants and stock.
    await page.goto(`/admin/products?q=${encodeURIComponent(`Hoodie ${RUN}`)}`);
    await expect(page.getByRole("row", { name: new RegExp(`Hoodie ${RUN}`) })).toContainText(
      "6 in stock · 2 variants",
    );
  });

  test("new product: options, grouped variants and prices saved in one go", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await page.goto("/admin/products/new");
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(`Tee ${RUN}`);
    await page.getByLabel("Price", { exact: true }).fill("20");

    await page.getByRole("button", { name: "Add options like size or color" }).click();
    await page.getByLabel("Option name").fill("Color");
    await page.getByLabel("Add a value to Color").fill("Red");
    await page.getByLabel("Add a value to Color").fill("Blue");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Add another option" }).click();
    await page.getByLabel("Option name").fill("Size");
    await page.getByLabel("Add a value to Size").fill("S");
    await page.getByLabel("Add a value to Size").fill("M");
    await page.getByRole("button", { name: "Done" }).click();

    // Grouped by the first option; the price typed earlier carries over.
    const table = variantsTable(page);
    await expect(table.getByRole("button", { name: /Red\s*2 variants/ })).toBeVisible();
    await expect(table.getByLabel("Price for Red / S")).toHaveValue("20");
    // A group's price sets all of its variants.
    await table.getByLabel("Price for all Blue").fill("25");
    await table.getByLabel("Price for all Blue").press("Enter");
    await expect(table.getByLabel("Price for Blue / M")).toHaveValue("25");
    await table.getByLabel("Available for Red / M").fill("4");

    // Select by option value.
    await page.getByRole("button", { name: "Select by Size" }).click();
    await page.getByRole("menuitem", { name: "S", exact: true }).click();
    await expect(page.getByRole("region", { name: "Bulk actions" })).toContainText("2 selected");

    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page.getByText("Product created")).toBeVisible();
    await page.waitForURL(/\/admin\/products\/[0-9a-f-]{36}$/);
    await expect(table.getByLabel("Price for Blue / S")).toHaveValue("25.00");
    await expect(table.getByLabel("Price for Red / S")).toHaveValue("20.00");
    await expect(table.getByLabel("Available for Red / M")).toHaveValue("4");
    await expect(page.getByText("Variable — has options")).toBeVisible();
  });

  test("inventory page: tabs, search, adjust and history", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await createSimple(page, `Candle ${RUN}`, {
      price: "9",
      sku: `CAN-${RUN}`,
      qty: "1",
      threshold: "3",
    });

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Inventory" })
      .click();
    await page.getByRole("searchbox", { name: "Search inventory" }).fill(`CAN-${RUN}`);
    const row = page.getByRole("row", { name: new RegExp(`Candle ${RUN}`) });
    await expect(row).toContainText("Low stock");

    await page.getByRole("tab", { name: "Low stock" }).click();
    await expect(page).toHaveURL(/stock=low/);
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: `Adjust stock for Candle ${RUN}` }).click();
    const dialog = page.getByRole("dialog", { name: "Adjust stock" });
    await dialog.getByLabel("Change by").fill("5");
    await dialog.getByLabel("Reason").selectOption("received");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Stock updated: Candle .* now 6/)).toBeVisible();
    // No longer low stock → leaves the Low stock view.
    await expect(row).toHaveCount(0);

    await page.getByRole("tab", { name: "All" }).click();
    await expect(row).toContainText("In stock");
    await row.getByRole("button", { name: `Stock history for Candle ${RUN}` }).click();
    await expect(
      page.getByRole("list", { name: "Stock movements" }).getByRole("listitem").first(),
    ).toContainText("+5");
  });

  test("catalog managers see stock but can't adjust it", async ({ page }) => {
    await signIn(page, "catalog@cartforge.test");
    await page.goto("/admin/inventory");
    await expect(page.getByRole("heading", { name: "Inventory", level: 1 })).toBeVisible();
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Adjust stock for/ })).toHaveCount(0);
  });

  test("back in stock requests are listed", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await page.goto("/admin/inventory");
    await page.getByRole("link", { name: "Back in stock requests" }).click();
    await expect(
      page.getByRole("heading", { name: "Back in stock requests", level: 1 }),
    ).toBeVisible();
  });
});
