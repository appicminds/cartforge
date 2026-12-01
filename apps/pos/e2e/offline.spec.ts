import { expect, test } from "@playwright/test";

/** POS-0 gate: the register installs as an app and opens with no connection. */
test("installable, and opens offline showing 'Not paired'", async ({ page, context }) => {
  await page.goto("/pos");
  await expect(page.getByRole("heading", { name: "Not paired" })).toBeVisible();
  await expect(page.getByText("Online", { exact: true })).toBeVisible();

  const manifest = await page.evaluate(async () => {
    const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href;
    return href ? ((await (await fetch(href)).json()) as Record<string, unknown>) : null;
  });
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/pos", scope: "/pos" });

  // The service worker takes control and caches the register.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Not paired" })).toBeVisible();
  await expect(page.getByText("Offline", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/offline-not-paired.png" });
  await context.setOffline(false);
});
