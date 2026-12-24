import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const RUN = `vi${Date.now().toString(36)}`;
const dusk = `Dusk ${RUN}`;

/** Types a value into an option's add field and presses Enter. */
async function addValue(page: Page, option: string, value: string) {
  const field = page.getByLabel(`Add a value to ${option}`);
  await field.fill(value);
  await field.press("Enter");
}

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
    await addValue(page, "Size", "S");
    await addValue(page, "Size", "M");
    await addValue(page, "Size", "L");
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

    // A saved variant opens on its own page: every field, its own Save.
    await page.getByRole("button", { name: "Actions for M" }).click();
    await page.getByRole("menuitem", { name: "Edit variant" }).click();
    await page.waitForURL(/\/variants\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: "M" })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Variants" }).getByRole("link", { name: /\bL\b/ }),
    ).toBeVisible();
    await page.getByLabel("SKU").fill(`HOOD-M-${RUN}`);
    await page.getByLabel("Weight", { exact: true }).fill("0.4");
    await page.getByLabel("Weight unit").selectOption("kg");
    await page.getByLabel("Country of origin").selectOption("PT");
    await page.getByLabel("HS code").fill("6110.20");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Variant saved").last()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("HS code")).toHaveValue("611020");
    await expect(page.getByLabel("Weight", { exact: true })).toHaveValue("0.4");
    await page.getByRole("link", { name: `Back to Hoodie ${RUN}` }).click();
    await expect(table.getByRole("row", { name: /\bM\b/ })).toContainText(`HOOD-M-${RUN}`);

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
    await addValue(page, "Color", "Red");
    await addValue(page, "Color", "Blue");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Add another option" }).click();
    await page.getByLabel("Option name").fill("Size");
    await addValue(page, "Size", "S");
    await addValue(page, "Size", "M");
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

  test("colour values: swatches in the list, a colour of your own, never cut off", async ({
    page,
  }) => {
    await signIn(page, "admin@cartforge.test");
    await page.goto("/admin/products/new");
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(`Scarf ${RUN}`);
    await page.getByLabel("Price", { exact: true }).fill("30");
    await page.getByRole("button", { name: "Add options like size or color" }).click();
    await page.getByLabel("Option name").fill("Color");
    await addValue(page, "Color", "Red");

    // The add field opens a checklist over the card's edge: tick several, it stays open.
    const add = page.getByLabel("Add a value to Color");
    await add.click();
    const list = page.getByRole("listbox", { name: "Color values" });
    await expect(list.getByRole("group", { name: "Standard colors" })).toBeVisible();
    await expect(list.getByRole("option", { name: "Red" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await list.getByRole("option", { name: "Black" }).click();
    await list.getByRole("option", { name: "Navy" }).click();
    await expect(page.getByLabel("Value 2")).toHaveValue("Black");
    await expect(page.getByLabel("Value 3")).toHaveValue("Navy");
    await expect(page.getByRole("button", { name: "Change the color for Black" })).toBeVisible();
    // Unticking removes it.
    await list.getByRole("option", { name: "Navy" }).click();
    await expect(page.getByLabel("Value 3")).toHaveCount(0);
    // Typing narrows the list; ticking from a search doesn't add the search text.
    await add.fill("Blu");
    await expect(list.getByRole("option", { name: "Black" })).toHaveCount(0);
    await list.getByRole("option", { name: "Blue", exact: true }).click();
    await page.getByLabel("Option name").click();
    await expect(page.getByLabel("Value 3")).toHaveValue("Blue");
    await expect(page.getByLabel("Value 4")).toHaveCount(0);

    // "Add new color" is always under the list.
    await add.click();
    await list.getByRole("option", { name: "Add new color" }).click();
    const dialog = page.getByRole("dialog", { name: "Add color" });
    await dialog.getByLabel("Name").fill(dusk);
    await dialog.getByRole("button", { name: "Add color" }).click();
    await expect(dialog.getByText("Pick a color, or type one like #16807a")).toBeVisible();
    await dialog.getByLabel("Hex code").fill("#c2876b");
    // Base colours follow the swatch until picked by hand; more than one is fine.
    await expect(dialog.getByRole("button", { name: "Brown" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await dialog.getByRole("button", { name: "Orange" }).click();
    await dialog.getByRole("button", { name: "Add color" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: `Change the color for ${dusk}` })).toBeVisible();
    // It's one of the store's colours now.
    await add.click();
    await expect(
      list.getByRole("group", { name: "Your colors" }).getByRole("option", { name: dusk }),
    ).toHaveAttribute("aria-selected", "true");
    await add.press("Escape");

    // Change it from its dot.
    await page.getByRole("button", { name: `Change the color for ${dusk}` }).click();
    const edit = page.getByRole("dialog", { name: `Color for ${dusk}` });
    await edit.getByRole("radio", { name: "#16807a" }).click();
    await edit.getByRole("button", { name: "Save color" }).click();
    await page.getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page.getByText("Product created")).toBeVisible();
    await page.waitForURL(/\/admin\/products\/[0-9a-f-]{36}$/);
    await page.reload();
    await page.getByRole("button", { name: "Edit Color" }).click();
    const dot = page.getByRole("button", { name: `Change the color for ${dusk}` });
    await expect(dot.locator("span")).toHaveAttribute("style", /rgb\(22, 128, 122\)/);
  });

  test("Settings → Colors: add, rename and delete a store color", async ({ page }) => {
    const plum = `Plum ${RUN}`;
    const aubergine = `Aubergine ${RUN}`;
    await signIn(page, "admin@cartforge.test");
    await page.goto("/admin/settings/colors");
    await expect(page.getByRole("heading", { name: "Colors", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Add color" }).click();
    const dialog = page.getByRole("dialog", { name: "Add color" });
    await dialog.getByLabel("Name").fill(plum);
    await dialog.getByLabel("Hex code").fill("#6b2d5c");
    // "Plum" says purple.
    await expect(dialog.getByRole("button", { name: "Purple" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await dialog.getByRole("button", { name: "Add color" }).click();
    await expect(page.getByText("Color added")).toBeVisible();
    const row = page.getByRole("listitem", { name: plum });
    await expect(row).toContainText("Purple");
    await expect(row).toContainText("Not used yet");

    // The same name twice is refused, whatever the case.
    await page.getByRole("button", { name: "Add color" }).click();
    await dialog.getByLabel("Name").fill(plum.toUpperCase());
    await dialog.getByLabel("Hex code").fill("#000000");
    await dialog.getByRole("button", { name: "Add color" }).click();
    await expect(dialog.getByRole("alert")).toContainText("already a color called");
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: `Actions for ${plum}` }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const edit = page.getByRole("dialog", { name: "Edit color" });
    await edit.getByLabel("Name").fill(aubergine);
    await edit.getByRole("button", { name: "Save color" }).click();
    await expect(page.getByText("Color saved")).toBeVisible();
    await expect(page.getByRole("listitem", { name: aubergine })).toBeVisible();

    await page.getByRole("button", { name: `Actions for ${aubergine}` }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("dialog", { name: `Delete ${aubergine}?` })
      .getByRole("button", { name: "Delete color" })
      .click();
    await expect(page.getByRole("listitem", { name: aubergine })).toHaveCount(0);
  });

  test("many variants: search, delete one, bulk editor", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    await page.goto("/admin/products/new");
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(`Sock ${RUN}`);
    await page.getByLabel("Price", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Add options like size or color" }).click();
    await page.getByLabel("Option name").fill("Color");
    for (const v of ["Red", "Blue", "Green"]) await addValue(page, "Color", v);
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Add another option" }).click();
    await page.getByLabel("Option name").fill("Size");
    for (const v of ["S", "M", "L"]) await addValue(page, "Size", v);
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page.getByText("Product created")).toBeVisible();
    await page.waitForURL(/\/admin\/products\/[0-9a-f-]{36}$/);
    const table = variantsTable(page);

    // Search narrows the table.
    await page.getByRole("searchbox", { name: "Search variants" }).fill("Green");
    await expect(table.getByLabel("Price for Green / M")).toBeVisible();
    await expect(table.getByLabel("Price for Red / S")).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Search variants" }).fill("");

    // Delete one combination: the other sizes and colors stay.
    await page.getByRole("button", { name: "Actions for Blue / L" }).click();
    await page.getByRole("menuitem", { name: "Delete variant" }).click();
    await page
      .getByRole("dialog", { name: "Delete Blue / L?" })
      .getByRole("button", { name: "Delete" })
      .click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Product saved").last()).toBeVisible();
    await expect(table.getByLabel("Price for Blue / L")).toHaveCount(0);
    await expect(table.getByLabel("Price for Red / L")).toBeVisible();
    await expect(table.getByLabel("Price for Blue / M")).toBeVisible();

    // Spreadsheet editor: fill a column for everyone, then one cell.
    await page.getByLabel("Select all variants").check();
    await page.getByRole("button", { name: "Bulk actions" }).click();
    await page.getByRole("menuitem", { name: "Open bulk editor" }).click();
    const sheet = page.getByRole("dialog", { name: "Bulk edit 8 variants" });
    await sheet.getByLabel("Price for all", { exact: true }).fill("12");
    await sheet.getByLabel("Price for all", { exact: true }).press("Enter");
    await expect(sheet.getByLabel("Price for Green / S", { exact: true })).toHaveValue("12");
    await sheet.getByLabel("Price for Red / M", { exact: true }).fill("14");
    await sheet.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Product saved").last()).toBeVisible();
    await expect(table.getByLabel("Price for Green / S")).toHaveValue("12.00");
    await expect(table.getByLabel("Price for Red / M")).toHaveValue("14.00");
  });

  test("locations: add one, stock per location, inventory filter", async ({ page }) => {
    await signIn(page, "admin@cartforge.test");
    const depot = `Depot ${RUN}`;
    await page.goto("/admin/settings/locations");
    await page.getByRole("button", { name: "Add location" }).click();
    const add = page.getByRole("dialog", { name: "Add location" });
    await add.getByLabel("Name").fill(depot);
    await add.getByLabel("City").fill("Porto");
    await add.getByLabel("Country").selectOption("PT");
    await add.getByRole("button", { name: "Add location" }).click();
    await expect(page.getByText("Location added")).toBeVisible();
    const listed = page.getByRole("listitem", { name: depot });
    await expect(listed).toContainText("Porto, Portugal");

    await createSimple(page, `Lamp ${RUN}`, { price: "30", sku: `LAMP-${RUN}`, qty: "5" });
    await page.goto(`/admin/inventory?q=${encodeURIComponent(`LAMP-${RUN}`)}`);
    const row = page.getByRole("row", { name: new RegExp(`Lamp ${RUN}`) });
    await page.getByLabel("Location", { exact: true }).selectOption({ label: depot });
    await expect(page).toHaveURL(/location=/);
    await row.getByRole("button", { name: `Adjust stock for Lamp ${RUN}` }).click();
    const dialog = page.getByRole("dialog", { name: "Adjust stock" });
    await expect(dialog).toContainText("0 on hand");
    await dialog.getByLabel("Change by").fill("4");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Stock updated: Lamp .* now 4/)).toBeVisible();

    // All locations adds them up.
    await page.getByLabel("Location", { exact: true }).selectOption({ label: "All locations" });
    await expect(page).not.toHaveURL(/location=/);
    await row.getByRole("button", { name: `Adjust stock for Lamp ${RUN}` }).click();
    await expect(dialog).toContainText("9 on hand across all locations");
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // A location holding stock can't be deactivated.
    await page.goto("/admin/settings/locations");
    await listed.getByRole("button", { name: `Actions for ${depot}` }).click();
    await page.getByRole("menuitem", { name: "Deactivate" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
    await expect(page.getByText(/still has 4 units/)).toBeVisible();

    // Emptied, it can (and leaves the other specs a single active location).
    await page.goto(`/admin/inventory?q=${encodeURIComponent(`LAMP-${RUN}`)}`);
    await page.getByLabel("Location", { exact: true }).selectOption({ label: depot });
    await expect(page).toHaveURL(/location=/);
    await row.getByRole("button", { name: `Adjust stock for Lamp ${RUN}` }).click();
    await dialog.getByRole("tab", { name: "Set counted quantity" }).click();
    await dialog.getByLabel("Counted quantity").fill("0");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Stock updated: Lamp .* now 0/)).toBeVisible();
    await page.goto("/admin/settings/locations");
    await listed.getByRole("button", { name: `Actions for ${depot}` }).click();
    await page.getByRole("menuitem", { name: "Deactivate" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
    await expect(listed).toContainText("Inactive");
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
    // Clicked as the search applied: the search stays too.
    await expect(page).toHaveURL(new RegExp(`q=CAN-${RUN}`));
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
