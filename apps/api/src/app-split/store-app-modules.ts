import type { Type } from "@nestjs/common";
import { MODULE_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import type { AppKey } from "@cartforge/types";
import { PopupsDataModule, PopupsModule } from "@shopsyard-app/popups/api";
import { WishlistDataModule, WishlistModule } from "@shopsyard-app/wishlist/api";
import { ReviewsModule } from "../reviews/reviews.module";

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
  { key: "reviews", module: ReviewsModule },
  { key: "popups", module: PopupsModule, apart: { dataModule: PopupsDataModule } },
  { key: "wishlist", module: WishlistModule, apart: { dataModule: WishlistDataModule } },
];

export function findStoreApp(key: string): StoreAppModule | undefined {
  return STORE_APP_MODULES.find((a) => a.key === key);
}

/**
 * The route prefixes of an app (below /api/v1), read from its module's controllers, e.g.
 * Popups: ["popups", "storefront/popups"]. So the list can't fall behind the code.
 */
export function appRoutePrefixes(module: Type): string[] {
  const controllers = (Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, module) ?? []) as Type[];
  const prefixes = new Set<string>();
  for (const c of controllers) {
    const path = Reflect.getMetadata(PATH_METADATA, c) as string | string[] | undefined;
    for (const p of ([] as string[]).concat(path ?? [])) {
      const clean = p.replace(/^\/+|\/+$/g, "").toLowerCase();
      // An app that runs apart must own its routes outright: no empty prefix and nothing
      // shared with the main system (internal/cron is the scheduler's, which calls the main API).
      if (!clean || clean === "internal" || clean.startsWith("internal/")) {
        throw new Error(`App routes must have their own prefix, not "${p}" (${c.name})`);
      }
      prefixes.add(clean);
    }
  }
  return [...prefixes];
}

/** Whether a request path (with or without its query) is one of these prefixes, below /api/v1. */
export function matchesPrefixes(url: string, prefixes: readonly string[]): boolean {
  const path = (url.split("?")[0] ?? "").toLowerCase();
  if (!path.startsWith("/api/v1/")) return false;
  const rest = path.slice("/api/v1/".length);
  return prefixes.some((p) => rest === p || rest.startsWith(`${p}/`));
}
