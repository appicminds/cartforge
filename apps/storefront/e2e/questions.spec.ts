import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { CatalogApi, RUN } from "./catalog-api";

/**
 * Reviews app, step 13 (docs/APPS.md §6.12): the Questions tab in Product reviews. A
 * shopper asks, the store answers, and the answer shows on the product page.
 */
test.describe("product questions", () => {
  let api: CatalogApi;
  let before: Record<string, unknown> = {};
  let product: { id: string; handle: string };
  const axe = async (page: import("@playwright/test").Page) =>
    (await new AxeBuilder({ page }).include("#reviews").withTags(["wcag2a", "wcag2aa"]).analyze())
      .violations;

  test.beforeAll(async () => {
    api = await CatalogApi.login();
    const app = await api.post<{ settings: Record<string, unknown> | null }>(
      "/apps/reviews/install",
    );
    before = {
      questions_form: app.settings?.questions_form ?? "anyone",
      new_question_alert: app.settings?.new_question_alert ?? true,
    };
    await api.patch("/apps/reviews/settings", {
      questions_form: "anyone",
      new_question_alert: false,
    });
    product = await api.post("/products", {
      title: `Linen Shirt ${RUN}`,
      price_minor: 6900,
      status: "active",
      inventory_quantity: 5,
    });
    await api.post("/reviews/questions", {
      product_id: product.id,
      body: "Does it shrink in the wash?",
      answer: "Only a little on a hot wash. Wash it cold to keep its size.",
    });
  });

  test.afterAll(async () => {
    await api.patch("/apps/reviews/settings", before);
  });

  test("a shopper reads the answers, asks a question and sees the store's answer", async ({
    page,
  }) => {
    await page.goto(`/products/${product.handle}`);
    const section = page.locator("#reviews");
    const tabs = section.getByRole("tablist", { name: "Reviews and questions" });
    await expect(tabs.getByRole("tab", { name: "Reviews (0)" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const questionsTab = tabs.getByRole("tab", { name: "Questions (1)" });
    await questionsTab.click();
    await expect(questionsTab).toHaveAttribute("aria-selected", "true");
    const panel = section.getByRole("tabpanel", { name: "Questions (1)" });
    await expect(panel.getByText("Does it shrink in the wash?")).toBeVisible();
    await expect(panel.getByText(/^Answered by /)).toBeVisible();
    await expect(panel.getByText("Wash it cold to keep its size.", { exact: false })).toBeVisible();
    // Arrow keys move between the tabs.
    await questionsTab.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(tabs.getByRole("tab", { name: "Reviews (0)" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    expect(await axe(page)).toEqual([]);

    await panel.getByRole("button", { name: "Ask a question" }).click();
    const form = panel.getByRole("region", { name: "Ask a question" });
    await form.getByRole("button", { name: "Send question" }).click();
    await expect(form.getByRole("alert").first()).toHaveText(
      "Please check the highlighted fields.",
    );
    await expect(form.getByText("Please enter a question")).toBeVisible();
    expect(await axe(page)).toEqual([]);

    await form.getByLabel("Your question", { exact: true }).fill(`Is the collar stiff? ${RUN}`);
    await form.getByLabel("Name shown with your question").fill("Sana K.");
    await form.getByLabel("Email", { exact: true }).fill(`ask+${RUN}@example.com`);
    await form.getByRole("button", { name: "Send question" }).click();
    await expect(form.getByRole("status")).toHaveText(
      /We have received your question\. You'll get an email with the answer\./,
    );
    // Not shown until it's answered.
    await expect(panel.getByText(`Is the collar stiff? ${RUN}`)).toHaveCount(0);

    const asked = await api.call<{ id: string; asker_email: string }[]>(
      "GET",
      `/reviews/questions?q=${encodeURIComponent(`collar stiff? ${RUN}`)}`,
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]!.asker_email).toBe(`ask+${RUN}@example.com`);
    await api.patch(`/reviews/questions/${asked[0]!.id}`, {
      answer: "It's soft from the first wear.",
    });

    // The answer email links to #questions, which opens the tab.
    await expect(async () => {
      await page.goto(`/products/${product.handle}?r=${Date.now()}#questions`);
      const tab = page.getByRole("tab", { name: "Questions (2)" });
      await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    const answered = page.getByRole("tabpanel", { name: "Questions (2)" });
    await expect(answered.getByText(`Is the collar stiff? ${RUN}`)).toBeVisible();
    await expect(answered.getByText("It's soft from the first wear.")).toBeVisible();
    await expect(answered).not.toContainText("@example.com");
    expect(await axe(page)).toEqual([]);
  });
});
