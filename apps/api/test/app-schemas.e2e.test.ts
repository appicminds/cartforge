import { afterAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { appLoginUrl, TEST_ENV } from "./test-env";

const APPS = {
  reviews: ["reviews", "review_requests", "product_questions", "review_media"],
  popups: ["signup_forms", "form_signups", "form_daily_stats"],
  wishlist: ["wishlists", "wishlist_items", "wishlist_emails", "wishlist_unsubscribes"],
} as const;
type App = keyof typeof APPS;
/**
 * Each store app's own schema and login (plan: "Each app's own database schema and login",
 * release 1; migration 20261229100000_app_schemas).
 */
describe("app schemas and logins", () => {
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("keeps each app's tables in its own schema, with the old names as views", async () => {
    for (const [app, tables] of Object.entries(APPS))
      for (const table of tables) {
        const rows = await prisma.$queryRaw<{ schemaname: string }[]>`
          SELECT schemaname FROM pg_tables WHERE tablename = ${table}`;
        expect(rows.map((r) => r.schemaname)).toEqual([app]);
        const views = await prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_views WHERE schemaname = 'public' AND viewname = ${table}`;
        expect(views[0]!.n).toBe(1);
      }
    // The previous release's containers still read and write through the old names.
    const [counts] = await prisma.$queryRawUnsafe<{ a: number; b: number }[]>(
      `SELECT (SELECT count(*)::int FROM public.reviews) AS a, (SELECT count(*)::int FROM reviews.reviews) AS b`,
    );
    expect(counts!.a).toBe(counts!.b);
  });

  for (const app of Object.keys(APPS) as App[]) {
    it(`lets app_${app} use its own tables and nothing else`, async () => {
      const own = createPrismaClient(appLoginUrl(app));
      try {
        for (const table of APPS[app])
          await own.$queryRawUnsafe(`SELECT count(*) FROM "${app}"."${table}"`);
        const refused = async (sql: string) =>
          expect(own.$queryRawUnsafe(sql)).rejects.toThrow(/permission denied/);
        // Never passwords, two-factor secrets or order keys, whatever its release grants.
        await refused(`SELECT password_hash FROM public.users`);
        await refused(`SELECT totp_secret FROM public.users`);
        await refused(`SELECT password_hash FROM public.customers`);
        await refused(`SELECT access_key_hash FROM public.orders`);
        // Nor change the main system's orders, products or staff.
        await refused(`UPDATE public.orders SET access_key_hash = access_key_hash WHERE false`);
        await refused(`DELETE FROM public.products WHERE false`);
        await refused(`DELETE FROM public.users WHERE false`);
        for (const other of Object.keys(APPS) as App[])
          if (other !== app) await refused(`SELECT count(*) FROM "${other}"."${APPS[other][0]}"`);
        // Nor through the old names.
        await refused(`SELECT count(*) FROM public."${APPS[app][0]}"`);
      } finally {
        await own.$disconnect();
      }
    });
  }
});
