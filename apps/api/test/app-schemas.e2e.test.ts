import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { TEST_ENV } from "./test-env";

const APPS = {
  reviews: ["reviews", "review_requests", "product_questions", "review_media"],
  popups: ["signup_forms", "form_signups", "form_daily_stats"],
  wishlist: ["wishlists", "wishlist_items", "wishlist_emails", "wishlist_unsubscribes"],
} as const;
type App = keyof typeof APPS;
const PASSWORD = "0123456789abcdef0123456789abcdef";

/** The URL the app's own login would use (the migrate step gives it its password). */
function loginUrl(app: App): string {
  const url = new URL(TEST_ENV.DATABASE_URL!);
  url.username = `app_${app}`;
  url.password = PASSWORD;
  return url.toString();
}

/**
 * Each store app's own schema and login (plan: "Each app's own database schema and login",
 * release 1; migration 20261229100000_app_schemas).
 */
describe("app schemas and logins", () => {
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);

  beforeAll(async () => {
    for (const app of Object.keys(APPS))
      await prisma.$executeRawUnsafe(`ALTER ROLE "app_${app}" WITH LOGIN PASSWORD '${PASSWORD}'`);
  });

  afterAll(async () => {
    for (const app of Object.keys(APPS))
      await prisma.$executeRawUnsafe(`ALTER ROLE "app_${app}" WITH NOLOGIN PASSWORD NULL`);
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
      const own = createPrismaClient(loginUrl(app));
      try {
        for (const table of APPS[app])
          await own.$queryRawUnsafe(`SELECT count(*) FROM "${app}"."${table}"`);
        const refused = async (sql: string) =>
          expect(own.$queryRawUnsafe(sql)).rejects.toThrow(/permission denied/);
        await refused(`SELECT count(*) FROM public.orders`);
        await refused(`SELECT count(*) FROM public.users`);
        await refused(`DELETE FROM public.products WHERE false`);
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
