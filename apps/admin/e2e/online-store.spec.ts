import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const RUN = Date.now().toString(36).toUpperCase();
/** An 8×8 PNG, for the media library. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWM4uagOK2IYWhIA10l6QYTNqzYAAAAASUVORK5CYII=";

async function scan(page: Page, label: string) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude("iframe")
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
    label,
  ).toEqual([]);
}

/**
 * Store builder: add a theme from a preset, customize it in the editor (click to
 * select in the preview, edit, undo, add a section, switch page), then delete it.
 * Works on an unpublished theme so the shared demo store's look never changes.
 */
test("customize a theme in the editor", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "admin@cartforge.test");
  await page.getByRole("link", { name: "Online store" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Current theme" })).toBeVisible();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await scan(page, "themes page");

  await page.getByRole("button", { name: "Add Bazaar" }).click();
  await expect(page.getByText("Bazaar added to your theme library")).toBeVisible();
  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Bazaar" })
    .filter({ has: page.getByRole("link", { name: "Customize" }) });
  await row.getByRole("button", { name: /More actions/ }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(`Eid ${RUN}`);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Theme renamed")).toBeVisible();
  const mine = page.getByRole("listitem").filter({ hasText: `Eid ${RUN}` });
  await mine.getByRole("link", { name: "Customize" }).click();

  // The editor: list on the left, the store in the middle.
  await expect(page.getByText(`Eid ${RUN}`)).toBeVisible();
  await expect(page.getByText("Unpublished", { exact: true })).toBeVisible();
  const preview = page.frameLocator('iframe[title="Store preview"]');
  const slide = preview.getByRole("heading", { level: 1, name: "The festive edit" });
  await expect(slide).toBeVisible({ timeout: 15_000 });

  // Click in the preview selects that block.
  await slide.click();
  await expect(page.getByRole("heading", { level: 2, name: "Slide" })).toBeVisible();
  await page.getByLabel("Heading", { exact: true }).fill(`Eid edit ${RUN}`);
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await expect(preview.getByRole("heading", { level: 1, name: `Eid edit ${RUN}` })).toBeVisible({
    timeout: 10_000,
  });
  await scan(page, "editor");

  // Undo puts it back.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(preview.getByRole("heading", { level: 1, name: "The festive edit" })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(preview.getByRole("heading", { level: 1, name: `Eid edit ${RUN}` })).toBeVisible({
    timeout: 10_000,
  });

  // Invalid values aren't saved.
  await page.getByLabel("Button link").fill("javascript:alert(1)");
  await expect(page.getByTestId("theme-problems")).toContainText(
    "Slideshow › Slide: Use a path on this store",
  );
  await expect(page.getByTestId("save-status")).toHaveText("Fix the highlighted settings");
  await page.getByLabel("Button link").fill("/products");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });

  // Add a section to the home page.
  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page.getByRole("dialog").getByRole("button", { name: "Video" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Video" })).toBeVisible();
  await page.getByLabel("YouTube or Vimeo link").fill("https://youtu.be/dQw4w9WgXcQ");
  await expect(
    preview.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]'),
  ).toBeAttached({ timeout: 10_000 });

  // An image-only banner: pick a picture from the library.
  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page.getByRole("dialog").getByRole("button", { name: "Image banner (image only)" }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Image banner (image only)" }),
  ).toBeVisible();
  // A fresh database has an empty library: put one picture in it first.
  const csrf = (await page.context().cookies()).find((c) => c.name === "cf_csrf")!.value;
  const upload = await page.request.post("/api/v1/media", {
    multipart: {
      file: {
        name: `banner-${RUN}.png`,
        mimeType: "image/png",
        buffer: Buffer.from(PNG, "base64"),
      },
    },
    headers: { "X-CSRF-Token": csrf, "X-Store-Id": "00000000-0000-4000-8000-000000000001" },
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  await page.getByRole("button", { name: "Image", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Choose an image" })
    .getByRole("listitem")
    .first()
    .getByRole("button")
    .click();
  await page.getByLabel("Link", { exact: true }).fill("/products");
  await expect(
    preview.locator('[data-cf-type="image_only_banner"] a[href="/products"] img'),
  ).toBeVisible({ timeout: 10_000 });

  // Brand color: the color schemes follow it.
  await page.getByRole("tab", { name: "Theme settings" }).click();
  await page.getByRole("button", { name: "Colors" }).click();
  await page.getByRole("textbox", { name: "Brand color" }).fill("#0e7490");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await expect
    .poll(
      () =>
        preview
          .locator("body")
          .evaluate(() =>
            getComputedStyle(document.documentElement).getPropertyValue("--sf-accent").trim(),
          ),
      { timeout: 10_000 },
    )
    .toBe("#0e7490");
  await scan(page, "colors panel");

  // Theme settings: fonts.
  await page.getByRole("button", { name: "Typography" }).click();
  await page.getByLabel("Heading font").selectOption("playfair");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });

  // Custom CSS on a section: unsafe CSS is refused, scoped CSS reaches the store.
  await page.getByRole("tab", { name: "Sections" }).click();
  await page
    .getByRole("list", { name: "Home page" })
    .getByRole("button", { name: "Video", exact: true })
    .click();
  await page.getByLabel("Custom CSS").fill("h2 { background: url(https://evil.example/x.png) }");
  await expect(page.getByTestId("theme-problems")).toContainText(
    "Video: Images and fonts from links",
  );
  await page.getByLabel("Custom CSS").fill(":scope { border-top: 3px solid rgb(255, 0, 0) }");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await expect
    .poll(
      () =>
        preview
          .locator('[data-cf-type="video"]')
          .evaluate((el) => getComputedStyle(el).borderTopColor),
      { timeout: 10_000 },
    )
    .toBe("rgb(255, 0, 0)");

  // An alternate product template.
  await page.getByLabel("Page to edit").selectOption("new:product");
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("bridal");
  await page.getByRole("dialog").getByRole("button", { name: "Create template" }).click();
  await expect(page.getByRole("list", { name: "Products: bridal" })).toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });

  // Dynamic values: insert {{ product.title }} into a text block.
  await page
    .getByRole("list", { name: "Products: bridal" })
    .getByRole("button", { name: "Add section" });
  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rich text" }).click();
  await page
    .getByRole("button", { name: /^Heading/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Insert dynamic value into Heading" }).click();
  await page.getByRole("button", { name: /Product title/ }).click();
  await expect(page.getByLabel("Heading", { exact: true })).toHaveValue(
    /\{\{ product\.title \}\}$/,
  );
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await page.getByLabel("Page to edit").selectOption("home");

  // Another page type.
  await page.getByRole("tab", { name: "Sections" }).click();
  await page.getByLabel("Page to edit").selectOption("product");
  await expect(
    page
      .getByRole("list", { name: "Products" })
      .getByRole("button", { name: "Product information", exact: true }),
  ).toBeVisible();
  await expect(preview.locator('[data-cf-type="main_product"]')).toBeVisible({ timeout: 15_000 });
  // A page can be put back to the theme's newest default design (Undo works until saved).
  await page.getByRole("button", { name: "Use Bazaar's latest layout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Replace layout" }).click();
  await expect(page.getByText("Layout replaced.")).toBeVisible();

  // The live store didn't change.
  await page.getByRole("link", { name: "Exit" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Current theme" })).toBeVisible();
  await page
    .getByRole("listitem")
    .filter({ hasText: `Eid ${RUN}` })
    .getByRole("button", { name: /More actions/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Theme deleted")).toBeVisible();
});

test("pages and menus", async ({ page }) => {
  await signIn(page, "admin@cartforge.test");
  await page.goto("/admin/online-store/pages/new?template=shipping");
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toHaveValue("Shipping policy");
  await title.fill(`Shipping ${RUN}`);
  await scan(page, "page editor");
  await page.getByRole("button", { name: "Create page" }).click();
  await expect(page.getByText("Page created")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/online-store\/pages\/[0-9a-f-]{36}$/);

  await page.goto("/admin/online-store/navigation");
  await expect(page.getByRole("link", { name: "Main menu" })).toBeVisible();
  await scan(page, "navigation");
  await page.getByRole("link", { name: "Add menu" }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(`Help ${RUN}`);
  await page.getByRole("button", { name: "Add menu item" }).click();
  await page.getByLabel("Item title").fill("Shipping");
  await page.getByLabel("Links to").selectOption("page");
  await page.getByLabel("Choose page").selectOption({ label: `Shipping ${RUN}` });
  await page.getByRole("button", { name: "Add menu item" }).click();
  await page.getByLabel("Item title").nth(1).fill("WhatsApp us");
  await page.getByLabel("Links to").nth(1).selectOption("url");
  await page.getByLabel("Web address").fill("https://wa.me/923001234567");
  await page.getByRole("button", { name: "Put WhatsApp us under the item above" }).click();
  await scan(page, "menu editor");
  await page.getByRole("button", { name: "Create menu" }).click();
  await expect(page.getByText("Menu created")).toBeVisible();

  // Tidy up.
  await page.getByRole("button", { name: "Delete menu" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Menu deleted")).toBeVisible();
  await page.goto("/admin/online-store/pages");
  await page.getByRole("link", { name: `Shipping ${RUN}` }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Page deleted")).toBeVisible();
});

test("blog posts", async ({ page }) => {
  await signIn(page, "admin@cartforge.test");
  await page.goto("/admin/online-store/blog");
  await expect(page.getByRole("heading", { level: 1, name: "Online store" })).toBeVisible();
  await scan(page, "blog posts");
  await page.getByRole("link", { name: "Add blog post" }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(`Eid guide ${RUN}`);
  await page.getByLabel("Excerpt").fill("How to style lawn for Eid.");
  await page.getByLabel("Author").fill("Sana");
  await page.getByRole("checkbox", { name: /^Published/ }).check();
  await scan(page, "blog post editor");
  await page.getByRole("button", { name: "Create blog post" }).click();
  await expect(page.getByText("Blog post created")).toBeVisible();
  await page.goto("/admin/online-store/blog");
  const row = page.getByRole("row").filter({ hasText: `Eid guide ${RUN}` });
  await expect(row).toContainText("Published");
  await expect(row).toContainText("News");
  await row.getByRole("link").click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Blog post deleted")).toBeVisible();
});

test("custom section, embed and saved sections", async ({ page }) => {
  test.setTimeout(90_000);
  const name = `Strip ${RUN}`;
  await signIn(page, "admin@cartforge.test");
  await page.goto("/admin/online-store");
  await page.getByRole("button", { name: "Add Minimal" }).click();
  await expect(page.getByText("Minimal added to your theme library")).toBeVisible();
  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Minimal" })
    .filter({ has: page.getByRole("link", { name: "Customize" }) })
    .first();
  await row.getByRole("link", { name: "Customize" }).click();
  const preview = page.frameLocator('iframe[title="Store preview"]');
  await expect(preview.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });

  // Custom section: two columns, add a countdown to column 2.
  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Custom section", exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 2, name: "Custom section" })).toBeVisible();
  await expect(preview.locator('[data-cf-type="custom_section"]')).toBeVisible({ timeout: 10_000 });
  const tree = page.getByRole("list", { name: "Custom section blocks" });
  await tree.getByRole("button", { name: "Add block" }).click();
  await page
    .getByRole("list", { name: "Blocks to add" })
    .getByRole("button", { name: "Countdown timer" })
    .click();
  await page.getByLabel("Ends at").fill("2030-01-01T12:00");
  await page.getByLabel("Column", { exact: true }).selectOption("2");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await expect(
    preview.locator('[data-cf-type="custom_section"]').getByText("Days", { exact: true }),
  ).toBeVisible({
    timeout: 10_000,
  });
  await scan(page, "custom section block");

  // Embed section with an Instagram post.
  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page.getByRole("dialog").getByRole("button", { name: "Embed", exact: true }).click();
  await page.getByLabel("Link", { exact: true }).fill("https://www.instagram.com/p/C0abcDEF123/");
  await expect(page.getByText("✓ Instagram")).toBeVisible();
  await expect(
    preview.locator('iframe[src="https://www.instagram.com/p/C0abcDEF123/embed"]'),
  ).toBeAttached({ timeout: 10_000 });
  await page.getByLabel("Link", { exact: true }).fill("https://evil.example/x");
  await expect(page.getByTestId("theme-problems")).toContainText("Embed: Use a link from YouTube");
  await page
    .getByLabel("Link", { exact: true })
    .fill("https://www.google.com/maps/place/Liberty+Market+Lahore");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });

  // Save the custom section and add a copy from "Saved sections".
  await page
    .getByRole("list", { name: "Home page" })
    .getByRole("button", { name: "Custom section", exact: true })
    .click();
  await page.getByRole("button", { name: "Save section to reuse" }).click();
  await page.getByRole("dialog", { name: "Save section" }).getByRole("textbox").fill(name);
  await page
    .getByRole("dialog", { name: "Save section" })
    .getByRole("button", { name: "Save" })
    .click();
  await expect(page.getByText(/Section saved/)).toBeVisible();
  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page
    .getByRole("dialog", { name: "Add section" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
  await expect(preview.locator('[data-cf-type="custom_section"]')).toHaveCount(2, {
    timeout: 10_000,
  });
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });

  // Tidy up: the saved section and the theme.
  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page.getByRole("button", { name: `Delete saved section ${name}` }).click();
  await expect(page.getByRole("button", { name: `Delete saved section ${name}` })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Exit" }).click();
  const mine = page
    .getByRole("listitem")
    .filter({ hasText: "Minimal" })
    .filter({ has: page.getByRole("link", { name: "Customize" }) })
    .first();
  await mine.getByRole("button", { name: /More actions/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Theme deleted")).toBeVisible();
});

test("custom code section: HTML on the page, scripts in an isolated frame", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "admin@cartforge.test");
  await page.goto("/admin/online-store");
  await page.getByRole("button", { name: "Add Minimal" }).click();
  await expect(page.getByText("Minimal added to your theme library")).toBeVisible();
  const row = () =>
    page
      .getByRole("listitem")
      .filter({ hasText: "Minimal" })
      .filter({ has: page.getByRole("link", { name: "Customize" }) })
      .first();
  await row().getByRole("link", { name: "Customize" }).click();
  const preview = page.frameLocator('iframe[title="Store preview"]');
  await expect(preview.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Add section" }).nth(1).click();
  await page.getByRole("dialog").getByRole("button", { name: "Custom code", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Custom code" })).toBeVisible();
  // Only two settings: Code and CSS.
  const panel = page.getByRole("complementary", { name: "Settings" });
  await expect(panel.getByRole("textbox")).toHaveCount(2);
  await scan(page, "custom code");

  const section = preview.locator('[data-cf-type="custom_code"]');
  await page
    .getByLabel("Code", { exact: true })
    .fill(
      '<div class="promo"><h2>Eid offer</h2><img src="x" onerror="alert(1)"></div><iframe src="https://evil.example/x"></iframe>',
    );
  // An event handler means scripts: the whole thing runs isolated.
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await expect(section.locator("iframe[sandbox]")).toBeAttached({ timeout: 10_000 });

  // Plain HTML is shown on the page, unknown frames removed, CSS scoped.
  await page
    .getByLabel("Code", { exact: true })
    .fill(
      '<div class="promo"><h2>Eid offer</h2><p>Up to 30% off</p></div><iframe src="https://evil.example/x"></iframe>',
    );
  await page
    .getByLabel("CSS", { exact: true })
    .fill(".promo { border-top: 4px solid rgb(0, 128, 0); }");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await expect(section.getByRole("heading", { name: "Eid offer" })).toBeVisible({
    timeout: 10_000,
  });
  await expect(section.locator("iframe")).toHaveCount(0);
  await expect
    .poll(() => section.locator(".promo").evaluate((el) => getComputedStyle(el).borderTopColor), {
      timeout: 10_000,
    })
    .toBe("rgb(0, 128, 0)");

  // A script runs, isolated: it can change its own frame but not the store's page.
  await page
    .getByLabel("Code", { exact: true })
    .fill(
      '<p id="out">waiting</p><script>document.getElementById("out").textContent = "script ran"</script>',
    );
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });
  await expect(section.frameLocator("iframe[sandbox]").getByText("script ran")).toBeVisible({
    timeout: 10_000,
  });

  // Unsafe CSS is refused.
  await page
    .getByLabel("CSS", { exact: true })
    .fill("p { background: url(http://insecure.example/a.png) }");
  await expect(page.getByTestId("theme-problems")).toContainText("Custom code: Use https:// links");
  await page.getByLabel("CSS", { exact: true }).fill("p { color: rgb(0, 0, 0) }");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", {
    timeout: 10_000,
  });

  await page.getByRole("link", { name: "Exit" }).click();
  await row()
    .getByRole("button", { name: /More actions/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Theme deleted")).toBeVisible();
});

/**
 * Noor comes with sample products: the library offers to add them and explains
 * what's added. (Adding them is covered by the API tests, so the shared demo
 * store's catalog stays as it is.)
 */
test("Noor theme offers sample products", async ({ page }) => {
  await signIn(page, "admin@cartforge.test");
  await page.getByRole("link", { name: "Online store" }).click();
  const card = page.getByRole("listitem").filter({ hasText: "Includes sample products." });
  await expect(card.getByText("Noor", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Add Noor" }).click();
  await expect(page.getByText("Noor added to your theme library")).toBeVisible();

  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Noor" })
    .filter({ has: page.getByRole("link", { name: "Customize" }) })
    .first();
  await row.getByRole("button", { name: "Add sample products" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("51 products with pictures")).toBeVisible();
  await expect(dialog.getByText("12 collections, such as Best sellers and New in")).toBeVisible();
  await scan(page, "sample products dialog");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await row.getByRole("button", { name: /More actions/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Theme deleted")).toBeVisible();
});

/** The library shows each theme as it looks with its changes (taken by the editor). */
test("theme library picture follows the editor's changes", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "admin@cartforge.test");
  await page.getByRole("link", { name: "Online store" }).click();
  await page.getByRole("button", { name: "Add Minimal" }).click();
  await expect(page.getByText("Minimal added to your theme library")).toBeVisible();
  const row = () =>
    page
      .getByRole("listitem")
      .filter({ hasText: "Minimal" })
      .filter({ has: page.getByRole("link", { name: "Customize" }) })
      .first();
  // Before any change: the preset's own picture.
  await expect(row().locator("img")).toHaveAttribute("src", "/theme-previews/minimal.webp");

  const uploaded = page.waitForResponse(
    (r) => r.url().includes("/thumbnail") && r.request().method() === "PUT" && r.ok(),
    { timeout: 45_000 },
  );
  await row().getByRole("link", { name: "Customize" }).click();
  await uploaded;
  await page.getByRole("link", { name: "Exit" }).click();
  await expect(row().locator("img")).toHaveAttribute(
    "src",
    /theme-thumbnails\/[0-9a-f]{64}\.webp$/,
  );

  await row()
    .getByRole("button", { name: /More actions/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Theme deleted")).toBeVisible();
});
