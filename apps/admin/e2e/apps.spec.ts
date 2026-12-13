import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openStore, signIn } from "./helpers";
import { API } from "./order-helpers";

const STORE = "00000000-0000-4000-8000-000000000001";

async function scan(page: Page, label: string) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
    label,
  ).toEqual([]);
}

/**
 * Start from "not installed, default settings" so the spec can run again on the same
 * database (a reinstall within 30 days brings back the settings from the last run).
 */
async function resetReviews() {
  const login = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000" },
    body: JSON.stringify({ email: "owner@cartforge.test", password: "CartForge!dev1" }),
  });
  const cookies = login.headers.getSetCookie().map((c) => c.split(";")[0]!);
  const csrf = cookies.find((c) => c.startsWith("cf_csrf="))!.split("=")[1]!;
  const call = async (method: string, path: string, body?: object) => {
    const res = await fetch(`${API}/apps/reviews${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        cookie: cookies.join("; "),
        "x-csrf-token": csrf,
        "x-store-id": STORE,
        origin: "http://localhost:3000",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  };
  await call("POST", "/install");
  await call("PATCH", "/settings", {
    request_delay_days: 5,
    request_after_shipped_days: 7,
    reminder_enabled: true,
    reminder_delay_days: 5,
    auto_publish_min_rating: 4,
    storefront_form: "off",
    new_review_digest: true,
  });
  await call("DELETE", "");
}

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });

test.describe("apps", () => {
  test.beforeAll(resetReviews);

  test("install Reviews from the App Store, change its settings, uninstall it", async ({
    page,
  }) => {
    await signIn(page, "owner@cartforge.test");
    await openStore(page, "Northwind Goods");
    await sidebar(page).getByRole("link", { name: "Apps", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Apps", level: 1 })).toBeVisible();
    await expect(page.getByText("No apps installed yet")).toBeVisible();

    await page.getByRole("link", { name: "Browse the App Store" }).click();
    await expect(page.getByRole("heading", { name: "App Store" })).toBeVisible();
    await scan(page, "App Store");
    await page
      .getByRole("list", { name: "Apps" })
      .getByRole("link", { name: /Reviews/ })
      .click();

    await expect(page.getByRole("heading", { name: "Reviews", level: 1 })).toBeVisible();
    await expect(page.getByText("Verified buyer badge on reviews from real orders")).toBeVisible();
    await scan(page, "App page");
    await page.getByRole("button", { name: "Install" }).click();

    // Lands on the app's Dashboard with one "Reviews are on" screen (no wizard), then
    // the checklist; the app now has its own place in the menu.
    await expect(page).toHaveURL(/\/admin\/apps\/reviews\/dashboard\?welcome=1$/);
    await expect(page.getByRole("heading", { name: "Reviews are on" })).toBeVisible();
    await expect(
      page.getByText(/asking for a review 5 days after their order is delivered/),
    ).toBeVisible();
    await expect(page.getByText(/Reviews with 4 stars or more go live on their own/)).toBeVisible();
    await scan(page, "Reviews are on");
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(page).toHaveURL(/\/admin\/apps\/reviews\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Reviews are on" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Reviews" })
      .getByRole("link", { name: "Settings" })
      .click();
    await expect(page).toHaveURL(/\/admin\/apps\/reviews\/settings$/);
    await expect(page.getByRole("heading", { name: "Review requests" })).toBeVisible();
    await expect(sidebar(page).getByRole("link", { name: "Reviews" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByLabel("Days after delivery")).toHaveValue("5");
    await expect(page.getByLabel("Publish automatically")).toHaveValue("4");
    await scan(page, "Reviews settings");

    // Change two settings; they stick after a reload.
    await page.getByLabel("Publish automatically").selectOption({ label: "Every review" });
    await page.getByLabel("Send one reminder").uncheck();
    await expect(page.getByLabel("Days after the first email")).toHaveCount(0);
    await page.getByLabel("Days after delivery").fill("0");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Enter a number of days from 1 to 60")).toBeVisible();
    await page.getByLabel("Days after delivery").fill("3");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Publish automatically")).toHaveValue("1");
    await expect(page.getByLabel("Send one reminder")).not.toBeChecked();
    await expect(page.getByLabel("Days after delivery")).toHaveValue("3");

    // Uninstall from the app's menu: data kept for 30 days.
    await page.getByRole("button", { name: "Reviews options" }).click();
    await page.getByRole("menuitem", { name: "Uninstall" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Uninstall" }).click();
    await expect(page).toHaveURL(/\/admin\/apps$/);
    await expect(page.getByText("No apps installed yet")).toBeVisible();
    await expect(sidebar(page).getByRole("link", { name: "Reviews" })).toHaveCount(0);

    await page.goto("/admin/apps/store/reviews");
    await expect(page.getByText("Your data from before is still here")).toBeVisible();
    await page.goto("/admin/apps/reviews/settings");
    await expect(page.getByText("Reviews isn't installed")).toBeVisible();
  });

  test("staff without app rights see apps but can't install them", async ({ page }) => {
    await signIn(page, "catalog@cartforge.test");
    await page.goto("/admin/apps/store/reviews");
    await expect(page.getByText("Ask the store owner to install this app")).toBeVisible();
    await expect(page.getByRole("button", { name: "Install" })).toHaveCount(0);
  });
});
