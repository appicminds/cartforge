import { execFileSync } from "node:child_process";
import path from "node:path";
import { APP_LOGIN_PASSWORD, applyTestEnv, TEST_ENV } from "./test-env";

/**
 * Bring the dedicated test database up to date (non-destructive) and upsert seed
 * data. Tests must not depend on an empty database, only on seeded records.
 */
export default async function setup(): Promise<void> {
  applyTestEnv();
  const dbPkg = path.resolve(__dirname, "../../../packages/database");
  const env = { ...process.env, ...TEST_ENV };
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: dbPkg,
    env,
    stdio: "pipe",
  });
  const { seed } = await import("@cartforge/database/seed");
  await seed(TEST_ENV.DATABASE_URL);
  // The store apps' own logins may sign in, as the migrate step lets them on the server.
  const { createPrismaClient } = await import("@cartforge/database");
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL!);
  try {
    for (const app of ["reviews", "popups", "wishlist"])
      await prisma.$executeRawUnsafe(
        `ALTER ROLE "app_${app}" WITH LOGIN PASSWORD '${APP_LOGIN_PASSWORD}'`,
      );
  } finally {
    await prisma.$disconnect();
  }
}
