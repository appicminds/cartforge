import { expect, test } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";

/** Colours picked for values in the admin show as swatches on the product page. */
test("product page shows the colours picked in the admin as swatches", async ({ page }) => {
  const api = await CatalogApi.login();
  const p = await api.post<{ id: string; handle: string; variants: { id: string }[] }>(
    "/products",
    {
      title: `Swatch Scarf ${RUN}`,
      product_type: "variable",
      variant_setup: {
        options: [
          {
            name: "Color",
            values: ["Desert Dusk", "Black"],
            swatches: { "Desert Dusk": "#c2876b" },
          },
        ],
        variants: [
          { combination: ["Desert Dusk"], price_minor: 3000, on_hand: 5 },
          { combination: ["Black"], price_minor: 3000, on_hand: 5 },
        ],
      },
    },
  );
  await api.call("PATCH", `/products/${p.id}`, { status: "active" });

  await page.goto(`/products/${p.handle}`);
  const colour = page.locator("fieldset", { hasText: "Color:" });
  const dusk = colour.locator("label", { hasText: "Desert Dusk" });
  await expect(dusk).toBeVisible();
  await expect(dusk.locator("span[aria-hidden]").first()).toHaveAttribute(
    "style",
    /#c2876b|rgb\(194, 135, 107\)/,
  );
  // Picking one names it beside the option.
  await colour.locator("label", { hasText: "Black" }).click();
  await expect(colour).toContainText("Color: Black");
});

/**
 * Colours chosen from the standard list have no picked hex: they still show as swatches
 * (the admin's colour for the name), on a theme without the "swatches" setting.
 */
test("standard colour names show as swatches too", async ({ page }) => {
  const api = await CatalogApi.login();
  const p = await api.post<{ id: string; handle: string }>("/products", {
    title: `Plain Colour Abaya ${RUN}`,
    product_type: "variable",
    variant_setup: {
      options: [
        { name: "Color", values: ["Black", "Navy"] },
        { name: "Size", values: ["52", "54"] },
      ],
      variants: [
        { combination: ["Black", "52"], price_minor: 3000, on_hand: 5 },
        { combination: ["Black", "54"], price_minor: 3000, on_hand: 5 },
        { combination: ["Navy", "52"], price_minor: 3000, on_hand: 5 },
        { combination: ["Navy", "54"], price_minor: 3000, on_hand: 5 },
      ],
    },
  });
  await api.call("PATCH", `/products/${p.id}`, { status: "active" });

  await page.goto(`/products/${p.handle}`);
  const colour = page.locator("fieldset", { hasText: "Color:" });
  const navy = colour.locator("label", { hasText: "Navy" });
  await expect(navy).toHaveAttribute("title", "Navy"); // a swatch, not a text button
  await expect(navy.locator("span[aria-hidden]").first()).toHaveAttribute(
    "style",
    /#1f2a6b|rgb\(31, 42, 107\)/,
  );
  await navy.click();
  await expect(colour).toContainText("Color: Navy");
  // Sizes stay as buttons.
  await expect(page.locator("fieldset", { hasText: "Size:" }).locator("label[title]")).toHaveCount(
    0,
  );
});
