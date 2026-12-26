import type { Type } from "@nestjs/common";
import { appRoutePrefixes, findStoreApp, STORE_APP_MODULES } from "./store-app-modules";

/** Injection token: the AppMode the API was started in (see `appModeFromEnv`). */
export const APP_MODE = Symbol("APP_MODE");

/** An app that runs in its own container, as the main API sees it. */
export interface ExternalApp {
  key: string;
  /** Where its container listens, e.g. http://app-popups:4000. */
  url: string;
  /** Its route prefixes below /api/v1. */
  prefixes: string[];
}

/**
 * How this API process runs (plan: "Running apps apart from the main system"):
 * - `all`: the main system and every app (local dev, tests, Vercel, and the server until
 *   compose.yml sets one of the variables below). Exactly as before the split.
 * - `only` (APP_ONLY=popups): one app's container. The core modules it needs, that app's
 *   module, and no other app; only the app's routes and /health answer.
 * - `main` (EXTERNAL_APPS=popups, POPUPS_URL=http://app-popups:4000): the main API without
 *   those apps' routes; it forwards them to the app's container.
 */
export type AppMode =
  | { kind: "all" }
  | { kind: "only"; key: string; prefixes: string[] }
  | { kind: "main"; external: ExternalApp[] };

export const ALL_APPS: AppMode = { kind: "all" };

function apartApp(key: string, variable: string) {
  const app = findStoreApp(key);
  if (!app) throw new Error(`${variable}: unknown app "${key}"`);
  if (!app.apart) throw new Error(`${variable}: the app "${key}" can't run apart yet`);
  return app as typeof app & { apart: NonNullable<typeof app.apart> };
}

/** Reads APP_ONLY, EXTERNAL_APPS and <KEY>_URL. Throws on a wrong value, so a bad setting stops the start. */
export function appModeFromEnv(env: NodeJS.ProcessEnv = process.env): AppMode {
  const only = env.APP_ONLY?.trim();
  const external = (env.EXTERNAL_APPS ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  if (only && external.length) throw new Error("Set APP_ONLY or EXTERNAL_APPS, not both");
  if (only) {
    const app = apartApp(only, "APP_ONLY");
    return { kind: "only", key: app.key, prefixes: appRoutePrefixes(app.module) };
  }
  if (!external.length) return ALL_APPS;
  return {
    kind: "main",
    external: [...new Set(external)].map((key) => {
      const app = apartApp(key, "EXTERNAL_APPS");
      const name = `${key.toUpperCase().replace(/-/g, "_")}_URL`;
      const raw = env[name]?.trim();
      if (!raw)
        throw new Error(`EXTERNAL_APPS has "${key}": set ${name} (e.g. http://app-${key}:4000)`);
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        throw new Error(`${name} is not a URL: ${raw}`);
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error(`${name} must be an http(s) URL: ${raw}`);
      }
      return { key: app.key, url: url.origin, prefixes: appRoutePrefixes(app.module) };
    }),
  };
}

/** The app modules to load in this mode, in the registry's order. */
export function appModulesFor(mode: AppMode): Type[] {
  if (mode.kind === "only") return [apartApp(mode.key, "APP_ONLY").module];
  const apart = new Set(mode.kind === "main" ? mode.external.map((a) => a.key) : []);
  return STORE_APP_MODULES.map((a) =>
    apart.has(a.key) && a.apart ? a.apart.dataModule : a.module,
  );
}
