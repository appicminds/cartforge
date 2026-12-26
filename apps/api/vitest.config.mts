import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // SWC is required so Nest's decorator metadata (DI) survives the test transform.
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    globalSetup: ["./test/global-setup.ts"],
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    server: {
      deps: {
        // Load @cartforge/server-kit and the store apps' API parts (store-apps/*/dist) with
        // Node's own require, as in production. Inlined, their CommonJS files would be loaded
        // twice (by Vite and by their own require calls), giving two copies of each DI token
        // (API_ENV, PrismaService…) and breaking Nest's DI.
        external: [/\/packages\/server-kit\/dist\//, /\/store-apps\/[^/]+\/dist\//],
      },
    },
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
