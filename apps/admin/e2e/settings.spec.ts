import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("Settings: own menu, General page saves and shows the order ID format", async ({ page }) => {
  await signIn(page, "admin@cartforge.test");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/general$/);
  const menu = page.getByRole("navigation", { name: "Settings" });
  await expect(menu.getByRole("link")).toHaveText([
    "Back",
    "General",
    "Checkout",
    "Payments",
    "Markets",
    "Locations",
    "Colors",
    "Coming soon",
    "Domains",
    "Team",
  ]);
  await expect(page.getByRole("heading", { level: 1, name: "General" })).toBeVisible();

  await page.getByLabel("Prefix").fill("NW-");
  await expect(page.getByTestId("order-id-example")).toContainText("NW-1001, NW-1002");
  await page.getByLabel("Phone").fill("+1 555 0100");
  await page.getByLabel("WhatsApp").fill("+1 555 0199");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Prefix")).toHaveValue("NW-");
  await expect(page.getByLabel("Phone")).toHaveValue("+1 555 0100");
  // Kept as digits with the country code, for wa.me links.
  await expect(page.getByLabel("WhatsApp")).toHaveValue("+15550199");

  // Put it back for other tests.
  await page.getByLabel("Prefix").fill("#");
  await page.getByLabel("Phone").fill("");
  await page.getByLabel("WhatsApp").fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();

  await menu.getByRole("link", { name: "Checkout" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();
  // Back leaves Settings: the full menu returns.
  await menu.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Products" }),
  ).toBeVisible();
});
