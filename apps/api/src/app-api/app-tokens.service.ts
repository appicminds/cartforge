import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpStatus, Injectable } from "@nestjs/common";
import { ERROR_CODES, findApp, isAppAvailable, isAppScope, type AppScope } from "@cartforge/types";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";

/** How long a token lives. An app asks for a new one when it runs out. */
export const APP_TOKEN_TTL_MS = 60 * 60 * 1000;
/** Tokens start with this, so a leaked one is easy to recognise in logs or code. */
export const APP_TOKEN_PREFIX = "sya_";
/** `last_used_at` is written at most this often, not on every call. */
const TOUCH_EVERY_MS = 5 * 60 * 1000;

/** Who is calling the app API: one app, for one store, with its scopes. */
export interface AppCaller {
  token_id: string;
  store_id: string;
  app_key: string;
  scopes: ReadonlySet<AppScope>;
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** The environment variable that holds an app's secret: APP_POPUPS_API_SECRET. */
export const appSecretVariable = (key: string) =>
  `APP_${key.toUpperCase().replace(/-/g, "_")}_API_SECRET`;

function sameSecret(given: string, want: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * App API tokens (docs/APPS.md §9, the app contract). An app proves who it is with its app
 * secret (APP_<KEY>_API_SECRET, made once on the server) and gets a token for one store, only
 * while it is installed there. A token lasts an hour and can do only what the app's catalog
 * entry lists (`scopes`). Several copies of an app can each hold their own token, so a second
 * server never cancels the first one's. Uninstalling ends the store's tokens at once.
 */
@Injectable()
export class AppTokensService {
  constructor(private readonly prisma: PrismaService) {}

  /** Swaps an app secret for a store's token. Same refusal for every wrong secret or app. */
  async issue(
    appKey: string,
    secret: string,
    storeId: string,
    now = new Date(),
  ): Promise<{ token: string; expires_at: string; scopes: AppScope[] }> {
    const app = findApp(appKey);
    const want = process.env[appSecretVariable(appKey)];
    if (!app || !want || want.length < 32 || !sameSecret(secret, want))
      throw new AppException(
        ERROR_CODES.UNAUTHENTICATED,
        "The app key or app secret is wrong.",
        HttpStatus.UNAUTHORIZED,
      );
    const installed = await this.prisma.storeApp.findUnique({
      where: { store_id_app_key: { store_id: storeId, app_key: app.key } },
      select: { status: true, store: { select: { status: true } } },
    });
    if (
      !isAppAvailable(app, process.env.CARTFORGE_PREVIEW_APPS) ||
      installed?.status !== "installed" ||
      installed.store.status !== "active"
    )
      throw AppException.notFound("Install");
    const token = `${APP_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const expires = new Date(now.getTime() + APP_TOKEN_TTL_MS);
    const scopes = [...app.scopes];
    await this.prisma.appApiToken.create({
      data: {
        store_id: storeId,
        app_key: app.key,
        token_hash: sha256(token),
        scopes,
        expires_at: expires,
      },
      select: { id: true },
    });
    return { token, expires_at: expires.toISOString(), scopes };
  }

  /** The caller behind a Bearer token, or null: unknown, expired, ended, or the app is gone. */
  async resolve(token: string, now = new Date()): Promise<AppCaller | null> {
    if (!token.startsWith(APP_TOKEN_PREFIX) || token.length > 100) return null;
    const row = await this.prisma.appApiToken.findUnique({
      where: { token_hash: sha256(token) },
      select: {
        id: true,
        store_id: true,
        app_key: true,
        scopes: true,
        expires_at: true,
        revoked_at: true,
        last_used_at: true,
        store: { select: { status: true } },
      },
    });
    if (!row || row.revoked_at || row.expires_at <= now || row.store.status !== "active")
      return null;
    const installed = await this.prisma.storeApp.findUnique({
      where: { store_id_app_key: { store_id: row.store_id, app_key: row.app_key } },
      select: { status: true },
    });
    if (installed?.status !== "installed") return null;
    if (!row.last_used_at || now.getTime() - row.last_used_at.getTime() > TOUCH_EVERY_MS)
      await this.prisma.appApiToken.update({
        where: { id: row.id },
        data: { last_used_at: now },
        select: { id: true },
      });
    return {
      token_id: row.id,
      store_id: row.store_id,
      app_key: row.app_key,
      scopes: new Set(row.scopes.filter(isAppScope)),
    };
  }
}
