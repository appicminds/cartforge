import type { Type } from "@nestjs/common";
import { MODULE_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import type { AppKey } from "@cartforge/types";
import { PopupsDataModule, PopupsModule } from "@shopsyard-app/popups/api";
import { WishlistDataModule, WishlistModule } from "@shopsyard-app/wishlist/api";
import { ReviewsDataModule, ReviewsModule } from "@shopsyard-app/reviews/api";

export interface StoreAppModule {
  key: AppKey;
  /** The app's Nest module: its controllers are its routes. */
  module: Type;
  /**
   * Set for an app that can run in its own container (plan: "Running apps apart from the main
   * system"). `dataModule` is what the main API still loads when the app runs apart: the
   * app's data parts without its routes (e.g. the purger that deletes an uninstalled app's
   * data, which runs in the main API's daily clean-up).
   */
  apart?: { dataModule: Type };
}

/** Every store app the API loads, in load order. The one place that lists them. */
export const STORE_APP_MODULES: readonly StoreAppModule[] = [
  { key: "reviews", module: ReviewsModule, apart: { dataModule: ReviewsDataModule } },
  { key: "popups", module: PopupsModule, apart: { dataModule: PopupsDataModule } },
  { key: "wishlist", module: WishlistModule, apart: { dataModule: WishlistDataModule } },
];

export function findStoreApp(key: string): StoreAppModule | undefined {
  return STORE_APP_MODULES.find((a) => a.key === key);
}

/**
 * Controller paths the main system shares with apps: `storefront` holds the core's storefront
 * routes too, so an app controller there owns only its own routes, one by one, and never the
 * whole prefix.
 */
const SHARED_ROOTS = new Set(["storefront"]);

const clean = (p: string) => p.replace(/^\/+|\/+$/g, "").toLowerCase();

/** The paths of a controller's handlers (`@Get("products/:handle/reviews")` …). */
function handlerPaths(c: Type): string[] {
  const paths = new Set<string>();
  for (const name of Object.getOwnPropertyNames(c.prototype)) {
    if (name === "constructor") continue;
    const fn = Object.getOwnPropertyDescriptor(c.prototype, name)?.value as unknown;
    if (typeof fn !== "function") continue;
    const path = Reflect.getMetadata(PATH_METADATA, fn) as string | string[] | undefined;
    for (const p of ([] as string[]).concat(path ?? [])) paths.add(clean(p));
  }
  return [...paths];
}

/**
 * The routes of an app (below /api/v1), read from its module's controllers, so the list can't
 * fall behind the code. Each entry is a prefix (`popups`: that path and everything below it)
 * or, under a shared root, one route ending in `$` (`storefront/products/:handle/reviews$`).
 * `:name` stands for any one path segment. Popups: ["popups", "storefront/popups"].
 */
export function appRoutePrefixes(module: Type): string[] {
  const controllers = (Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, module) ?? []) as Type[];
  const prefixes = new Set<string>();
  for (const c of controllers) {
    const path = Reflect.getMetadata(PATH_METADATA, c) as string | string[] | undefined;
    for (const p of ([] as string[]).concat(path ?? [])) {
      const root = clean(p);
      // An app that runs apart must own its routes outright: no empty prefix and nothing
      // shared with the main system (internal/cron is the scheduler's, which calls the main API).
      if (!root || root === "internal" || root.startsWith("internal/")) {
        throw new Error(`App routes must have their own prefix, not "${p}" (${c.name})`);
      }
      if (!SHARED_ROOTS.has(root)) {
        prefixes.add(root);
        continue;
      }
      const own = handlerPaths(c);
      if (!own.length || own.includes("")) {
        throw new Error(`App routes under "${root}" need their own path (${c.name})`);
      }
      for (const h of own) prefixes.add(`${root}/${h}$`);
    }
  }
  return [...prefixes];
}

/** Whether a request path (with or without its query) is one of these routes, below /api/v1. */
export function matchesPrefixes(url: string, prefixes: readonly string[]): boolean {
  const path = (url.split("?")[0] ?? "").toLowerCase();
  if (!path.startsWith("/api/v1/")) return false;
  const rest = path.slice("/api/v1/".length).replace(/\/+$/, "").split("/");
  return prefixes.some((p) => {
    const exact = p.endsWith("$");
    const want = (exact ? p.slice(0, -1) : p).split("/");
    if (exact ? rest.length !== want.length : rest.length < want.length) return false;
    return want.every((w, i) => (w.startsWith(":") ? rest[i] !== "" : w === rest[i]));
  });
}
