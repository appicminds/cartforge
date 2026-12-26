import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openStore, signIn } from "./helpers";
import { API, placeOrder } from "./order-helpers";

const STORE = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "http://localhost:3000";
const RUN = Math.random().toString(36).slice(2, 7);
const PRODUCT = `Review Lamp ${RUN}`;
let productHandle = "";
let productId = "";

async function scan(page: Page, label: string) {
  // A sandboxed email preview runs no scripts, so axe can't look inside it.
  const r = await new AxeBuilder({ page })
    .exclude("iframe[sandbox]")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
    label,
  ).toEqual([]);
}

async function ownerApi() {
  const login = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email: "owner@cartforge.test", password: "CartForge!dev1" }),
  });
  const cookies = login.headers.getSetCookie().map((c) => c.split(";")[0]!);
  const csrf = cookies.find((c) => c.startsWith("cf_csrf="))!.split("=")[1]!;
  return async <T = unknown>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        cookie: cookies.join("; "),
        "x-csrf-token": csrf,
        "x-store-id": STORE,
        origin: ORIGIN,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? (undefined as T) : ((await res.json()) as { data: T }).data;
  };
}

/** Reviews installed on Northwind with exactly three reviews of a fresh product. */
async function seed() {
  const api = await ownerApi();
  await api("POST", "/apps/reviews/install");
  for (;;) {
    const page = await api<{ id: string }[]>("GET", "/reviews?status=all&page_size=100");
    if (!page.length) break;
    await api("POST", "/reviews/bulk", { ids: page.map((r) => r.id), action: "delete" });
  }
  const product = await api<{ id: string; handle: string }>("POST", "/products", {
    title: PRODUCT,
    price_minor: 4200,
    status: "active",
  });
  productHandle = product.handle;
  productId = product.id;
  const add = (body: object) => api("POST", "/reviews", { product_id: product.id, ...body });
  await add({
    rating: 5,
    title: "Lovely warm light",
    body: "Brightens the whole reading corner.",
    author_name: "Ada Lovelace",
    author_email: "ada@example.com",
    submitted_at: new Date(Date.now() - 3 * 86400_000).toISOString(),
  });
  await add({
    rating: 4,
    body: "Good lamp, the cable is a little short.",
    author_name: "Cy Twombly",
    submitted_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
  });
  await add({
    rating: 2,
    title: "Arrived scratched",
    body: "The base had a scratch out of the box.",
    author_name: "Ben Okri",
    status: "pending",
  });
}

const reviewByAuthor = (page: Page, name: string) => page.getByRole("article", { name });

test.describe("reviews", () => {
  test.beforeAll(seed);

  test("moderate reviews: publish, reply, search, bulk hide, add and delete", async ({ page }) => {
    await signIn(page, "owner@cartforge.test");
    await openStore(page, "Northwind Goods");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: "Apps", exact: true }).click();
    await nav.getByRole("link", { name: "Reviews" }).click();
    await expect(page).toHaveURL(/\/admin\/apps\/reviews\/dashboard$/);
    await page
      .getByRole("navigation", { name: "Reviews" })
      .getByRole("link", { name: "Reviews" })
      .click();

    // Opens on Pending because a review is waiting.
    await expect(page).toHaveURL(/\/admin\/apps\/reviews\/reviews$/);
    await expect(page.getByRole("tab", { name: "Pending (1)" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const summary = page.getByRole("region", { name: "Rating summary" });
    await expect(summary).toContainText("4.5");
    await expect(summary).toContainText("Based on 2 published reviews");
    await expect(reviewByAuthor(page, "Ben Okri")).toContainText("Arrived scratched");
    await expect(reviewByAuthor(page, "Ada Lovelace")).toHaveCount(0);
    await scan(page, "Pending reviews");

    // Publish the waiting review: the average now counts it.
    await reviewByAuthor(page, "Ben Okri").getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Review published")).toBeVisible();
    await expect(summary).toContainText("3.7");
    await expect(page.getByRole("tab", { name: "Pending (0)" })).toBeVisible();
    await expect(page.getByText("You're all caught up.")).toBeVisible();

    await page.getByRole("tab", { name: "Published (3)" }).click();
    await expect(page.getByRole("article")).toHaveCount(3);

    // Reply publicly to one review.
    const ada = reviewByAuthor(page, "Ada Lovelace");
    await ada.getByRole("button", { name: "More actions for the review by Ada Lovelace" }).click();
    await page.getByRole("menuitem", { name: "Reply publicly" }).click();
    await ada.getByLabel("Public reply").fill("Thank you, Ada!");
    await ada.getByRole("button", { name: "Post reply" }).click();
    await expect(page.getByText("Reply posted")).toBeVisible();
    await expect(ada.getByText("Your reply")).toBeVisible();
    await expect(ada).toContainText("Thank you, Ada!");

    // Search and filters.
    await page.getByLabel("Search reviews").fill("cable");
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(reviewByAuthor(page, "Cy Twombly")).toBeVisible();
    await page.getByLabel("Search reviews").fill("");
    await page.getByLabel("Filter by rating").selectOption("5");
    await expect(page.getByRole("article")).toHaveCount(1);
    await page.getByLabel("Filter by rating").selectOption("");
    await page.getByLabel("Sort reviews").selectOption("lowest");
    await expect(page.getByRole("article").first()).toContainText("Ben Okri");

    // Select all → Hide.
    await page.getByLabel("Select all reviews on this page").check();
    const bulk = page.getByRole("region", { name: "Bulk actions" });
    await expect(bulk).toContainText("3 selected");
    await bulk.getByRole("button", { name: "Hide" }).click();
    await expect(page.getByText("Hid 3 reviews")).toBeVisible();
    await expect(page.getByText("No published reviews")).toBeVisible();
    await expect(summary).toContainText("Based on 0 published reviews");

    // Add a review by hand: checks first, then a real one.
    await page.getByRole("button", { name: "Add review" }).click();
    const dialog = page.getByRole("dialog", { name: "Add review" });
    await dialog.getByRole("button", { name: "Add review" }).click();
    await expect(dialog.getByText("Choose a product")).toBeVisible();
    await expect(dialog.getByText("Choose 1 to 5 stars")).toBeVisible();
    await expect(dialog.getByText("Enter the reviewer's name")).toBeVisible();
    await scan(page, "Add review dialog");
    await dialog.getByRole("searchbox").fill(RUN);
    await dialog.getByRole("radio", { name: PRODUCT }).click();
    await expect(dialog.getByRole("button", { name: "Change product" })).toBeVisible();
    await dialog.getByRole("radio", { name: "5 stars" }).check({ force: true });
    await dialog.getByLabel("Reviewer's name").fill("Dee Walker");
    await dialog.getByLabel("Review", { exact: true }).fill("Bought two at the market.");
    await dialog.getByRole("button", { name: "Add review" }).click();
    await expect(page.getByText("Review published")).toBeVisible();
    const dee = reviewByAuthor(page, "Dee Walker");
    await expect(dee).toContainText("Added by the store");
    await expect(dee).not.toContainText("Verified buyer");
    await expect(summary).toContainText("Based on 1 published review");

    // Delete it.
    await dee.getByRole("button", { name: "More actions for the review by Dee Walker" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete review" }).click();
    await expect(page.getByText("Review deleted")).toBeVisible();
    await expect(dee).toHaveCount(0);
    await page.getByRole("tab", { name: "Hidden (3)" }).click();
    await expect(page.getByRole("article")).toHaveCount(3);
    await scan(page, "Hidden reviews");
  });

  test("staff who can't moderate see reviews but no actions", async ({ page }) => {
    await signIn(page, "catalog@cartforge.test");
    await page.goto("/admin/apps/reviews/reviews");
    await page.getByRole("tab", { name: /^All/ }).click();
    await expect(page.getByRole("article").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Add review" })).toHaveCount(0);
    await expect(page.getByLabel("Select all reviews on this page")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Hide" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Import" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Export" })).toHaveCount(0);
  });

  test("import a Judge.me export, then export every review", async ({ page }) => {
    await signIn(page, "owner@cartforge.test");
    await openStore(page, "Northwind Goods");
    await page.goto("/admin/apps/reviews/reviews");
    await page.getByRole("button", { name: "Import" }).click();
    const dialog = page.getByRole("dialog", { name: "Import reviews" });
    await expect(dialog).toContainText("Judge.me");
    const csv =
      "title,body,rating,review_date,source,curated,reviewer_name,reviewer_email,product_id,product_handle,reply,reply_date,picture_urls,ip_address,location\n" +
      `So warm,"Lovely light, ${RUN}.",5,2023-05-01 10:00:00 UTC,web,ok,Rumi ${RUN},rumi@example.com,1,${productHandle},Thanks!,,,,\n` +
      `,,4,2023-05-02,web,not-yet,Hafiz ${RUN},,1,${productHandle},,,,,\n` +
      `Old,Gone,5,2023-05-03,web,ok,Attar,,1,no-such-product-${RUN},,,,,\n`;
    await dialog.getByLabel("CSV file").setInputFiles({
      name: "judgeme_reviews.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await expect(dialog.getByText("Judge.me export")).toBeVisible();
    await expect(dialog.getByRole("list", { name: "First rows" })).toContainText(
      `Rumi ${RUN} on ${PRODUCT}`,
    );
    await expect(dialog.getByRole("list", { name: "Problems found" })).toContainText(
      `No product with handle "no-such-product-${RUN}".`,
    );
    await scan(page, "import preview");
    await dialog.getByRole("button", { name: "Import 2 reviews" }).click();
    await expect(dialog.getByText("Import finished")).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole("list", { name: "Import results" })).toContainText("2Added");
    await dialog.getByRole("button", { name: "Done" }).click();

    // Kept their status and are marked as imported.
    await page.getByRole("tab", { name: /^All/ }).click();
    await page.getByLabel("Search reviews").fill(RUN);
    const rumi = reviewByAuthor(page, `Rumi ${RUN}`);
    await expect(rumi).toContainText("Imported");
    await expect(rumi).toContainText("Thanks!");
    await page.getByRole("tab", { name: /^Pending/ }).click();
    await expect(reviewByAuthor(page, `Hafiz ${RUN}`)).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^reviews_export_\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await (await import("node:fs/promises")).readFile(await file.path(), "utf8");
    expect(text).toContain("product_handle,product_title,rating");
    expect(text).toContain(`Rumi ${RUN}`);
    expect(text).toContain("rumi@example.com");
  });

  test("dashboard: counts, approve a pending review, getting started and branding", async ({
    page,
  }) => {
    const api = await ownerApi();
    await api("PATCH", "/apps/reviews/settings", {
      star_color: null,
      setup_done: [],
      setup_skipped: [],
      setup_hidden: false,
    });
    try {
      await signIn(page, "owner@cartforge.test");
      await openStore(page, "Northwind Goods");
      await page.goto("/admin/apps/reviews/dashboard");
      await expect(
        page.getByRole("heading", { name: /^Good (morning|afternoon|evening)/ }),
      ).toBeVisible();
      // At a glance: the shared strip, one tab per figure, each opening its daily chart.
      const tiles = page.getByRole("region", { name: "At a glance" });
      await expect(tiles.getByRole("tab")).toHaveCount(5);
      for (const t of [
        "Requests sent",
        "Response rate",
        "Reviews collected",
        "With photos or video",
        "Sales from review emails",
      ])
        await expect(tiles).toContainText(t);
      await expect(tiles.getByRole("tab", { name: /Reviews collected/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await tiles.getByRole("tab", { name: /Requests sent/ }).click();
      await expect(tiles.getByRole("img", { name: /^Review requests sent per day/ })).toBeVisible();
      await expect(page.getByRole("complementary").getByText("New reviews")).toBeVisible();
      const aside = page.getByRole("complementary", { name: "Rating, emails and shortcuts" });
      await expect(aside).toContainText("Average rating");
      await expect(
        aside.getByRole("meter", { name: "Review requests used this month" }),
      ).toBeVisible();

      // A review waiting for approval shows here, with the same actions as the Reviews tab.
      await api("POST", "/reviews", {
        product_id: productId,
        rating: 3,
        body: "Fine, a bit dim.",
        author_name: `Hafiz Dash ${RUN}`,
        status: "pending",
      });
      await page.reload();
      const hafiz = reviewByAuthor(page, `Hafiz Dash ${RUN}`);
      await expect(hafiz).toBeVisible();
      await scan(page, "Dashboard");
      await hafiz.getByRole("button", { name: "Publish" }).click();
      await expect(page.getByText("Review published")).toBeVisible();
      await expect(hafiz).toHaveCount(0);

      // Getting started → Branding: pick a star colour; the step ticks.
      await page.getByRole("button", { name: "Last 90 days" }).click();
      await expect(page.getByRole("button", { name: "Last 90 days" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.getByRole("link", { name: "Choose your star and brand colours" }).click();
      await expect(page).toHaveURL(/\/admin\/apps\/reviews\/settings\/look$/);
      const star = page.getByRole("group", { name: "Star colour" });
      await expect(star.getByRole("radio", { name: /Use theme/ })).toBeChecked();
      await star.getByRole("radio", { name: "Choose a colour" }).check();
      await star.getByLabel("Star colour: hex code").fill("blue");
      await expect(star.getByText("Enter a hex code")).toBeVisible();
      await star.getByLabel("Star colour: hex code").fill("#e11d48");
      await scan(page, "Branding");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Look saved")).toBeVisible();
      await page.reload();
      await expect(star.getByLabel("Star colour: hex code")).toHaveValue("#e11d48");

      await page
        .getByRole("navigation", { name: "Reviews" })
        .getByRole("link", { name: "Dashboard" })
        .click();
      await expect(
        page.getByRole("link", { name: "Choose your star and brand colours (done)" }),
      ).toBeVisible();

      // Skip an optional step, then hide the checklist and bring it back.
      await page.getByRole("button", { name: "Skip: Offer a discount for photo reviews" }).click();
      await expect(
        page.getByRole("link", { name: "Offer a discount for photo reviews (skipped)" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Hide", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Getting started" })).toHaveCount(0);
      await page.getByRole("button", { name: "Show the getting-started checklist" }).click();
      await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
    } finally {
      await api("PATCH", "/apps/reviews/settings", {
        star_color: null,
        setup_done: [],
        setup_skipped: [],
        setup_hidden: false,
      });
    }
  });

  test("collecting page, private reply and the order's review request card", async ({ page }) => {
    const api = await ownerApi();
    const author = `Rae ${RUN}`;
    await api("POST", "/reviews", {
      product_id: productId,
      rating: 5,
      body: "Exactly as pictured.",
      author_name: author,
      author_email: `rae-${RUN}@example.com`,
    });
    await signIn(page, "owner@cartforge.test");
    await openStore(page, "Northwind Goods");

    // Collecting: the email meter, then requests, publishing and the reward.
    await page.goto("/admin/apps/reviews/settings");
    await expect(
      page.getByRole("meter", { name: "Review requests used this month" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Review requests" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reward for photos and videos" })).toBeVisible();
    await scan(page, "Collecting");

    // A private reply goes by email and is noted on the review.
    await page.goto("/admin/apps/reviews/reviews");
    await page.getByRole("tab", { name: /^Published/ }).click();
    const card = reviewByAuthor(page, author);
    await card.getByRole("button", { name: `More actions for the review by ${author}` }).click();
    await page.getByRole("menuitem", { name: "Reply privately" }).click();
    const dialog = page.getByRole("dialog", { name: `Reply privately to ${author}` });
    await dialog.getByLabel("Message").fill("Thanks for the kind words!");
    await scan(page, "Private reply");
    await dialog.getByRole("button", { name: "Send email" }).click();
    // Development and CI only log emails, so the reply is honestly reported as not sent.
    const outcome = page.getByText(
      new RegExp(`Reply emailed to ${author}|Email isn't set up, so the reply wasn't sent`),
    );
    await expect(outcome).toBeVisible();
    if ((await outcome.textContent())?.startsWith("Reply emailed"))
      await expect(card.getByText(/You replied privately by email/)).toBeVisible();
    else await dialog.getByRole("button", { name: "Cancel" }).click();

    // The order page's card: send the request now, then cancel its reminder.
    const order = await placeOrder("rv9");
    const list = await api<{ id: string; number: string }[]>(
      "GET",
      `/orders?q=${encodeURIComponent(order.number)}`,
    );
    await page.goto(`/admin/orders/${list.find((o) => o.number === order.number)!.id}`);
    const req = page.getByRole("region", { name: "Review request" });
    await expect(req).toContainText(
      "Goes out automatically a few days after the order is delivered.",
    );
    await expect(req).toContainText(/review requests used this month/);
    await req.getByRole("button", { name: "Send now" }).click();
    await expect(page.getByText(/Review request sent|It will go out next month/)).toBeVisible();
    await scan(page, "Order review request");
  });

  test("emails: edit words with a live preview, reset; notifications and the review link", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const api = await ownerApi();
    await api("PATCH", "/apps/reviews/settings", { emails: {}, notify_emails: [] });
    await signIn(page, "owner@cartforge.test");
    await openStore(page, "Northwind Goods");
    await page.goto("/admin/apps/reviews/settings");
    await page
      .getByRole("navigation", { name: "Settings pages" })
      .getByRole("link", { name: "Emails" })
      .click();

    const customers = page.getByRole("list", { name: "To customers" });
    await expect(customers.getByRole("listitem")).toHaveCount(5);
    await expect(page.getByRole("list", { name: "To you" }).getByRole("listitem")).toHaveCount(3);
    await scan(page, "Emails");
    await page.getByRole("link", { name: "Edit Review request" }).click();
    await expect(page).toHaveURL(/settings\/emails\?email=request$/);

    // The preview follows the words as they're typed.
    const heading = page.getByLabel("Heading");
    await expect(heading).toHaveValue("How did we do?");
    const frame = page.frameLocator('iframe[title="Preview of the Review request email"]');
    await expect(frame.getByRole("heading", { name: "How did we do?" })).toBeVisible();
    await heading.fill("A minute for ");
    await page.getByRole("button", { name: "Insert Your store's name" }).click();
    await expect(heading).toHaveValue("A minute for {store_name}");
    await expect(
      frame.getByRole("heading", { name: "A minute for Northwind Goods" }),
    ).toBeVisible();
    await page.getByRole("checkbox", { name: /Products from the order/ }).click();
    await page.getByRole("button", { name: "Mobile" }).click();
    await expect(page.getByRole("button", { name: "Mobile" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await scan(page, "Email editor");

    // Empty words can't be saved.
    await page.getByLabel("Subject").fill("");
    await expect(page.getByText("Can't be empty")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await page.getByLabel("Subject").fill("How was your order from {store_name}?");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Email saved")).toBeVisible();

    // A test send says plainly when email isn't set up (development only logs emails).
    await page.getByRole("button", { name: "Send me a test" }).click();
    await expect(
      page.getByText(/Test email sent to owner@cartforge.test|Email isn't set up/),
    ).toBeVisible();

    await page.getByRole("link", { name: "← All emails" }).click();
    await expect(customers.getByRole("listitem").first()).toContainText("Edited");
    await page.getByRole("link", { name: "Edit Review request" }).click();
    await page.getByRole("button", { name: "Reset to the default words" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
    await expect(page.getByText("Email reset")).toBeVisible();
    await expect(page.getByLabel("Heading")).toHaveValue("How did we do?");

    // Notifications: the switches save at once; addresses have their own Save.
    await page.goto("/admin/apps/reviews/settings/notifications");
    await page.getByRole("checkbox", { name: /Weekly summary/ }).click();
    await expect(page.getByText("Weekly summary off")).toBeVisible();
    await page.getByRole("checkbox", { name: /Weekly summary/ }).click();
    await expect(page.getByText("Weekly summary on")).toBeVisible();
    const who = page.getByLabel("Email addresses");
    await who.fill("not-an-email");
    await expect(page.getByText("not-an-email isn't an email address")).toBeVisible();
    await who.fill(`team-${RUN}@example.com`);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Addresses saved")).toBeVisible();
    await scan(page, "Notifications");
    await api("PATCH", "/apps/reviews/settings", { notify_emails: [] });

    // The new-review email's Publish link opens that one review.
    const pending = await api<{ id: string }>("POST", "/reviews", {
      product_id: productId,
      rating: 3,
      body: "It's fine.",
      author_name: `Link ${RUN}`,
      status: "pending",
    });
    await page.goto(`/admin/apps/reviews/reviews?review=${pending.id}&publish=1`);
    await expect(page.getByText("Waiting for your approval")).toBeVisible();
    const card = reviewByAuthor(page, `Link ${RUN}`);
    await card.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Review published")).toBeVisible();
    await expect(page.getByText("Waiting for your approval")).toHaveCount(0);
    await scan(page, "One review");
  });

  test("look: the widgets gallery adds a widget to the live theme", async ({ page }) => {
    test.setTimeout(90_000);
    const api = await ownerApi();
    const live = (await api<{ id: string; role: string }[]>("GET", "/themes")).find(
      (t) => t.role === "live",
    )!;
    const before = (await api<{ data: unknown }>("GET", `/themes/${live.id}`)).data;
    try {
      await signIn(page, "owner@cartforge.test");
      await openStore(page, "Northwind Goods");
      await page.goto("/admin/apps/reviews/settings/look");
      const gallery = page.getByRole("list", { name: "Review widgets" });
      await expect(gallery.getByRole("listitem")).toHaveCount(8);
      await expect(gallery.getByRole("listitem", { name: "Product reviews" })).toContainText(
        "On your theme",
      );
      const photos = gallery.getByRole("listitem", { name: "Customer photos" });
      await expect(photos).toContainText("Shows on: Home page");
      await scan(page, "Widgets gallery");
      await photos.getByRole("button", { name: "Add to theme: Customer photos" }).click();
      await expect(page.getByText("Added to the end of your home page")).toBeVisible();
      await expect(photos).toContainText("On your theme");
      await expect(photos.getByRole("button", { name: /Add to theme/ })).toHaveCount(0);
      await expect(
        photos.getByRole("link", { name: "Change what it shows: Customer photos" }),
      ).toHaveAttribute("href", `/admin/online-store/themes/${live.id}/editor`);
    } finally {
      await api("PUT", `/themes/${live.id}/data`, { data: before });
      await api("POST", `/themes/${live.id}/publish`);
    }
  });

  test("reviews: shoppers' reports show on the review and as a filter", async ({ page }) => {
    const api = await ownerApi();
    const [one] = await api<{ id: string; author_name: string }[]>(
      "GET",
      "/reviews?status=published&page_size=1",
    );
    const res = await fetch(`${API}/storefront/reviews/${one!.id}/report`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-store-id": STORE,
        "x-shopper-ip": `192.0.2.${Math.floor(Math.random() * 200) + 1}`,
      },
      body: JSON.stringify({ reason: "spam" }),
    });
    expect(res.ok).toBe(true);
    await signIn(page, "owner@cartforge.test");
    await openStore(page, "Northwind Goods");
    await page.goto("/admin/apps/reviews/reviews");
    await page.getByRole("tab", { name: /^Published/ }).click();
    await page.getByLabel("Filter by type").selectOption("reported");
    const card = reviewByAuthor(page, one!.author_name);
    await expect(card).toContainText(/Reported (once|\d+ times)/);
  });

  test("collecting: extra questions are added, ordered, turned off and deleted", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const api = await ownerApi();
    const clear = async () => {
      for (const a of await api<{ id: string }[]>("GET", "/reviews/attributes"))
        await api("DELETE", `/reviews/attributes/${a.id}`);
    };
    await clear();
    try {
      await signIn(page, "owner@cartforge.test");
      await openStore(page, "Northwind Goods");
      await page.goto("/admin/apps/reviews/settings");
      await expect(page.getByText("No extra questions yet.")).toBeVisible();

      // A ready-made scale: the words are filled in.
      await page.getByRole("button", { name: "Add question: Fit" }).click();
      const dialog = page.getByRole("dialog", { name: "Add a question" });
      await expect(dialog.getByLabel("Question")).toHaveValue("How does it fit?");
      await expect(dialog.getByLabel("Middle")).toHaveValue("True to size");
      await scan(page, "Add a question");
      await dialog.getByRole("button", { name: "Add question" }).click();
      await expect(page.getByText("Question added")).toBeVisible();
      const list = page.getByRole("list", { name: "Extra questions" });
      await expect(list.getByRole("listitem", { name: "How does it fit?" })).toContainText(
        "Scale of 5",
      );

      // Yes or no, required.
      await page.getByRole("button", { name: "Add question: Would you recommend it?" }).click();
      await dialog.getByLabel("Customers must answer").check();
      await dialog.getByRole("button", { name: "Add question" }).click();
      const rec = list.getByRole("listitem", { name: "Would you recommend this product?" });
      await expect(rec).toContainText("Required");
      // Only one yes-or-no question.
      await expect(
        page.getByRole("button", { name: "Add question: Would you recommend it?" }),
      ).toHaveCount(0);

      // Its own: one choice, for chosen products; empty options are refused first.
      await page.getByRole("button", { name: "Your own question" }).click();
      await dialog.getByRole("radio", { name: /One choice/ }).check();
      await dialog.getByLabel("Question").fill("Who is it for?");
      await dialog.getByRole("button", { name: "Add question" }).click();
      await expect(dialog.getByText("Add at least two options")).toBeVisible();
      await dialog.getByLabel("Options").fill("Me\nA gift");
      await dialog.getByRole("radio", { name: "Chosen products" }).check();
      await dialog.getByRole("button", { name: "Add question" }).click();
      await expect(dialog.getByText("Choose at least one product")).toBeVisible();
      await dialog
        .getByRole("group", { name: "Find products" })
        .getByRole("checkbox")
        .first()
        .check();
      await dialog.getByRole("button", { name: "Add question" }).click();
      const who = list.getByRole("listitem", { name: "Who is it for?" });
      await expect(who).toContainText("1 product");
      await scan(page, "Extra questions");

      // Order, off, edit, delete.
      await rec.getByRole("button", { name: "Move up: Would you recommend this product?" }).click();
      await expect(page.getByText("Order saved")).toBeVisible();
      await expect(list.getByRole("listitem").first()).toHaveAccessibleName(
        "Would you recommend this product?",
      );
      await who.getByRole("checkbox", { name: "Ask" }).uncheck();
      await expect(page.getByText("Question turned off")).toBeVisible();
      await expect(who).toContainText("Off");
      await who.getByRole("button", { name: "Edit: Who is it for?" }).click();
      const edit = page.getByRole("dialog", { name: "Edit question" });
      await edit.getByLabel("Question").fill("Who did you buy it for?");
      await edit.getByRole("button", { name: "Save question" }).click();
      const renamed = list.getByRole("listitem", { name: "Who did you buy it for?" });
      await expect(renamed).toBeVisible();
      await renamed.getByRole("button", { name: "Delete: Who did you buy it for?" }).click();
      await page
        .getByRole("dialog", { name: "Delete this question?" })
        .getByRole("button", { name: "Delete question" })
        .click();
      await expect(page.getByText("Question deleted")).toBeVisible();
      await expect(list.getByRole("listitem")).toHaveCount(2);
    } finally {
      await clear();
    }
  });

  test("questions: answer, edit, hide, add and delete; who may ask; the alert switch", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const api = await ownerApi();
    const clear = async () => {
      for (const q of await api<{ id: string }[]>(
        "GET",
        "/reviews/questions?status=all&page_size=100",
      ))
        await api("DELETE", `/reviews/questions/${q.id}`);
    };
    await clear();
    try {
      const asked = `Does it take a standard bulb? ${RUN}`;
      const res = await fetch(`${API}/storefront/products/${productHandle}/questions`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-store-id": STORE },
        body: JSON.stringify({
          body: asked,
          asker_name: "Omar R.",
          asker_email: `omar-${RUN}@example.com`,
        }),
      });
      expect(res.status).toBe(201);

      await signIn(page, "owner@cartforge.test");
      await openStore(page, "Northwind Goods");
      await page.goto("/admin/apps/reviews/dashboard");
      const waiting = page.getByText("Unanswered questions (1)");
      await expect(waiting).toBeVisible();
      await expect(page.getByRole("article", { name: "Question from Omar R." })).toBeVisible();
      await page
        .getByRole("navigation", { name: /Reviews/ })
        .getByRole("link", { name: "Questions" })
        .click();
      await expect(page).toHaveURL(/\/admin\/apps\/reviews\/questions$/);
      await expect(page.getByRole("tab", { name: "Pending (1)" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const card = page.getByRole("article", { name: "Question from Omar R." });
      await expect(card.getByText(asked)).toBeVisible();
      await expect(card).toContainText(`omar-${RUN}@example.com`);
      await scan(page, "Questions");

      // Answer: it moves to Answered and the shopper is emailed.
      await card.getByRole("button", { name: "Answer" }).click();
      await card.getByLabel("Your answer").fill("Yes, any E27 bulb up to 60 W.");
      await expect(card.getByText("The shopper who asked gets it by email.")).toBeVisible();
      await card.getByRole("button", { name: "Publish answer" }).click();
      // (In development emails are only logged, so the toast doesn't promise one.)
      await expect(page.getByText(/^Answer published/)).toBeVisible();
      await expect(page.getByRole("tab", { name: "Pending (0)" })).toBeVisible();
      await expect(page.getByText("No questions waiting for an answer")).toBeVisible();
      await page.getByRole("tab", { name: "Answered (1)" }).click();
      await expect(card).toContainText("Yes, any E27 bulb up to 60 W.");

      // Edit the question, then hide and show it.
      await card
        .getByRole("button", { name: "More actions for the question from Omar R." })
        .click();
      await page.getByRole("menuitem", { name: "Edit question" }).click();
      const edit = page.getByRole("dialog", { name: "Edit question" });
      await edit.getByLabel("Question").fill(`Does it take a standard E27 bulb? ${RUN}`);
      await edit.getByRole("button", { name: "Save" }).click();
      await expect(card).toContainText(`Does it take a standard E27 bulb? ${RUN}`);
      await card.getByRole("button", { name: "Hide" }).click();
      await expect(page.getByRole("tab", { name: "Hidden (1)" })).toBeVisible();
      await page.getByRole("tab", { name: "Hidden (1)" }).click();
      await card.getByRole("button", { name: "Show" }).click();
      await expect(page.getByRole("tab", { name: "Answered (1)" })).toBeVisible();

      // The store adds one it's often asked, with its answer.
      await page.getByRole("button", { name: "Add question" }).click();
      const add = page.getByRole("dialog", { name: "Add question" });
      await add.getByRole("button", { name: "Add question" }).click();
      await expect(add.getByText("Choose a product")).toBeVisible();
      await expect(add.getByText("Enter the question")).toBeVisible();
      await add.getByPlaceholder("Search products").fill(PRODUCT);
      await add.getByText(PRODUCT).first().click();
      await add.getByLabel("Question").fill(`How long is the cable? ${RUN}`);
      await add.getByLabel("Answer (optional)").fill("1.8 metres.");
      await scan(page, "Add question");
      await add.getByRole("button", { name: "Add question" }).click();
      await expect(page.getByText("Question published")).toBeVisible();
      await page.getByRole("tab", { name: "Answered (2)" }).click();
      const mine = page.getByRole("article", { name: /Question from / }).filter({
        hasText: `How long is the cable? ${RUN}`,
      });
      await expect(mine).toContainText("Added by the store");

      // Delete it.
      await mine.getByRole("button", { name: /More actions for the question from / }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page
        .getByRole("dialog", { name: "Delete this question?" })
        .getByRole("button", { name: "Delete" })
        .click();
      await expect(page.getByText("Question deleted")).toBeVisible();
      await expect(page.getByRole("tab", { name: "Answered (1)" })).toBeVisible();

      // From the new-question email: the one question, ready to answer.
      const id = (await api<{ id: string }[]>("GET", "/reviews/questions?status=all"))[0]!.id;
      await page.goto(`/admin/apps/reviews/questions?question=${id}`);
      await expect(page.getByRole("link", { name: "All questions" })).toBeVisible();
      await expect(page.getByRole("article", { name: "Question from Omar R." })).toBeVisible();

      // Settings: who may ask, and the alert switch.
      await page.goto("/admin/apps/reviews/settings");
      const who = page.getByLabel("“Ask a question” on product pages");
      await expect(who).toHaveValue("anyone");
      await who.selectOption("customers");
      await page.getByRole("button", { name: "Save", exact: true }).last().click();
      await expect
        .poll(
          async () =>
            (await api<{ settings: { questions_form: string } }>("GET", "/apps/reviews")).settings
              .questions_form,
        )
        .toBe("customers");
      await page.goto("/admin/apps/reviews/settings/notifications");
      const alert = page.getByRole("checkbox", { name: /New questions/ });
      await expect(alert).toBeChecked();
      await alert.click();
      await expect(page.getByText("New question emails off")).toBeVisible();
      await scan(page, "Notifications");
    } finally {
      await clear();
      await api("PATCH", "/apps/reviews/settings", {
        questions_form: "anyone",
        new_question_alert: true,
      });
    }
  });

  test("highlights and share images: pick a sentence, remove it, download a picture", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const api = await ownerApi();
    const author = `Ines Highlight ${RUN}`;
    const r = await api<{ id: string }>("POST", "/reviews", {
      product_id: productId,
      rating: 5,
      body: "Bright but never harsh. I read for hours with it and my eyes don't get tired! Ok.",
      author_name: author,
    });
    try {
      await signIn(page, "owner@cartforge.test");
      await openStore(page, "Northwind Goods");
      await page.goto("/admin/apps/reviews/reviews");
      await page.getByRole("tab", { name: /^Published/ }).click();
      await page.getByLabel("Search reviews").fill(author);
      const card = reviewByAuthor(page, author);
      await expect(card).toBeVisible();

      await card.getByRole("button", { name: `More actions for the review by ${author}` }).click();
      await page.getByRole("menuitem", { name: "Add highlight" }).click();
      const dialog = page.getByRole("dialog", { name: "Add highlight" });
      await expect(dialog.getByRole("radio")).toHaveCount(3);
      await expect(dialog.getByRole("radio", { name: /^Ok\./ })).toBeDisabled();
      await expect(dialog.getByRole("button", { name: "Add highlight" })).toBeDisabled();
      await dialog.getByText("I read for hours with it and my eyes don't get tired!").click();
      await expect(dialog.getByRole("figure", { name: "Preview" })).toContainText(author);
      await scan(page, "Add highlight");
      await dialog.getByRole("button", { name: "Add highlight" }).click();
      await expect(page.getByText("Highlight added")).toBeVisible();
      await expect(card.getByText("Highlights")).toBeVisible();
      await expect(card).toContainText("“I read for hours with it and my eyes don't get tired!”");

      // Share image: three looks, two sizes, a PNG download.
      await card.getByRole("button", { name: `More actions for the review by ${author}` }).click();
      await page.getByRole("menuitem", { name: "Share image" }).click();
      const share = page.getByRole("dialog", { name: "Share image" });
      await expect(share.getByRole("group", { name: "Look" }).getByRole("radio")).toHaveCount(3);
      await share.getByRole("radio", { name: "Dark" }).check();
      await share.getByRole("radio", { name: "Wide (1920 × 1080)" }).check();
      await expect(share.getByRole("img", { name: /^Preview: “I read for hours/ })).toBeVisible();
      const size = await share
        .locator("canvas")
        .evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
      expect(size).toEqual([1920, 1080]);
      await scan(page, "Share image");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        share.getByRole("button", { name: "Download PNG" }).click(),
      ]);
      expect(download.suggestedFilename()).toBe(
        `review-ines-highlight-${RUN.toLowerCase()}-wide.png`,
      );
      await share.getByRole("button", { name: "Close" }).click();

      await card
        .getByRole("button", {
          name: "Remove highlight: I read for hours with it and my eyes don't get tired!",
        })
        .click();
      await expect(page.getByText("Highlight removed")).toBeVisible();
      await expect(card.getByText("Highlights")).toHaveCount(0);
    } finally {
      await api("DELETE", `/reviews/${r.id}`);
    }
  });

  test("look: rating icon, names and dates; old Branding links open Look", async ({ page }) => {
    const api = await ownerApi();
    const maya = await api<{ id: string }>("POST", "/reviews", {
      product_id: productId,
      rating: 5,
      body: "Bright and simple.",
      author_name: `Maya Lopez${RUN}`,
    });
    try {
      await signIn(page, "owner@cartforge.test");
      await openStore(page, "Northwind Goods");
      await page.goto("/admin/apps/reviews/settings/branding");
      await expect(page).toHaveURL(/\/admin\/apps\/reviews\/settings\/look$/);
      await expect(
        page
          .getByRole("navigation", { name: "Settings pages" })
          .getByRole("link", { name: "Look" }),
      ).toHaveAttribute("aria-current", "page");
      const icon = page.getByRole("group", { name: "Rating icon" });
      await expect(icon.getByRole("radio", { name: "Star" })).toBeChecked();
      await icon.getByRole("radio", { name: "Paw" }).check();
      const names = page.getByLabel("Reviewer names");
      await names.selectOption({ label: "First name and last initial" });
      await expect(page.getByText("Shows as “Maya L.”.")).toBeVisible();
      await page.getByLabel("Dates").selectOption({ label: "How long ago, like 3 days ago" });
      await scan(page, "Look");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Look saved")).toBeVisible();
      const s = await api<{ settings: Record<string, unknown> }>("GET", "/apps/reviews");
      expect(s.settings).toMatchObject({
        star_icon: "paw",
        name_format: "first_initial",
        date_format: "relative",
      });
      // Shoppers see the shortened name; the admin keeps the full one.
      const shop = await fetch(`${API}/storefront/products/${productHandle}/reviews`, {
        headers: { "x-store-id": STORE },
      }).then((r) => r.json() as Promise<{ data: { author_name: string }[] }>);
      expect(shop.data.map((r) => r.author_name)).toContain(`Maya L.`);
      expect(JSON.stringify(shop)).not.toContain(`Lopez${RUN}`);
      await page.reload();
      await expect(icon.getByRole("radio", { name: "Paw" })).toBeChecked();
    } finally {
      await api("DELETE", `/reviews/${maya.id}`);
      await api("PATCH", "/apps/reviews/settings", {
        star_icon: "star",
        name_format: "full",
        date_format: "date",
        setup_done: [],
      });
    }
  });

  test("collecting: Google Shopping feed and products without review requests", async ({
    page,
  }) => {
    const api = await ownerApi();
    try {
      await signIn(page, "owner@cartforge.test");
      await openStore(page, "Northwind Goods");
      await page.goto("/admin/apps/reviews/settings");
      await page.getByRole("checkbox", { name: /Share reviews with Google/ }).check();
      await page.getByLabel("Match products by").selectOption({ label: "Barcode (GTIN)" });
      await expect(page.getByLabel("Start of each ID (optional)")).toHaveCount(0);
      await page.getByLabel("Match products by").selectOption({ label: "SKU" });
      const prefix = page.getByLabel("Start of each ID (optional)");
      await prefix.fill("US <x>");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Use letters, numbers, _ - . or : only")).toBeVisible();
      await prefix.fill("US_");
      await expect(page.getByText(/Save to turn the feed on/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Copy feed address" })).toBeDisabled();

      // More options → a product that never gets an automatic request.
      await page.getByText("More options").click();
      await page.getByRole("searchbox", { name: "Add a product" }).fill(PRODUCT);
      await page.getByRole("radio", { name: PRODUCT }).check();
      const left = page.getByRole("list", { name: "Products without review requests" });
      await expect(left.getByRole("listitem")).toHaveCount(1);
      await expect(left).toContainText(PRODUCT);
      await scan(page, "Collecting with Google Shopping");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Settings saved")).toBeVisible();
      await expect(page.getByText(/In Google Merchant Center, add this address/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Copy feed address" })).toBeEnabled();

      const feed = await api<{ url: string; enabled: boolean }>("GET", "/reviews/google-feed");
      expect(feed.enabled).toBe(true);
      const xml = await fetch(`${API}/storefront/reviews/google-feed.xml`, {
        headers: { "x-store-id": STORE },
      });
      expect(xml.status).toBe(200);
      expect(await xml.text()).toContain("<version>2.3</version>");

      await page.reload();
      await page.getByText("More options").click();
      await expect(left).toContainText(PRODUCT);
      await left.getByRole("button", { name: `Ask about ${PRODUCT} again` }).click();
      await expect(left).toHaveCount(0);
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Settings saved")).toBeVisible();
      expect(await api("GET", "/reviews/requests/excluded-products")).toEqual([]);
    } finally {
      await api("PATCH", "/apps/reviews/settings", {
        google_feed_enabled: false,
        google_feed_id_source: "sku",
        google_feed_id_prefix: "",
        request_excluded_product_ids: [],
        setup_done: [],
      });
    }
  });

  test("every Reviews screen works at 375 px wide", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, "owner@cartforge.test");
    await openStore(page, "Northwind Goods");
    const text = (t: string) => (p: Page) => p.getByText(t).first();
    const screens: [string, string, (p: Page) => ReturnType<Page["getByText"]>][] = [
      ["Dashboard", "/admin/apps/reviews/dashboard", text("Getting started")],
      [
        "Reviews",
        "/admin/apps/reviews/reviews",
        (p) => p.getByRole("tablist", { name: "Review status" }),
      ],
      [
        "Questions",
        "/admin/apps/reviews/questions",
        // The list, or its empty state when no earlier test has added a question.
        (p) =>
          p
            .getByRole("tablist", { name: "Question status" })
            .or(p.getByText("No questions yet"))
            .first(),
      ],
      ["Collecting", "/admin/apps/reviews/settings", text("Review requests")],
      ["Look", "/admin/apps/reviews/settings/look", text("Rating icon")],
      ["Emails", "/admin/apps/reviews/settings/emails", text("Review request")],
      ["Notifications", "/admin/apps/reviews/settings/notifications", text("New reviews")],
    ];
    for (const [label, path, ready] of screens) {
      await page.goto(path);
      await expect(ready(page), label).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${label}: no sideways scrolling at 375 px`).toBeLessThanOrEqual(0);
      await scan(page, `${label} at 375 px`);
    }
  });
});
