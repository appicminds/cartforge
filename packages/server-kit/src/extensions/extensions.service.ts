import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma, StoreApp } from "@cartforge/database";
import {
  APP_KEYS,
  APP_CATALOG,
  APP_DATA_RETENTION_DAYS,
  APP_ERROR_CODES,
  findApp,
  isAppAvailable,
  type AppDefinition,
  type AppKey,
  type StoreAppDetail,
  type StoreAppView,
} from "@cartforge/types";
import { APP_SETTINGS_SCHEMAS, readAppSettings } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service.js";
import { AppException } from "../common/app-exception.js";
import { OutboxService } from "../common/outbox.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

export interface ExtensionActor {
  store_id: string;
  user_id: string | null;
  request_id?: string;
}

const DAY_MS = 86_400_000;

/** Deletes an app's own data for one store. Runs inside the purge transaction. */
export type PurgeFn = (tx: Prisma.TransactionClient, storeId: string) => Promise<void>;

/**
 * The app platform, phase 1 (docs/APPS.md §2): first-party apps from a fixed catalog,
 * installed per store. Uninstalling keeps the app's data for 30 days so that a
 * reinstall restores it; `purgeExpired` deletes it after that.
 */
@Injectable()
export class ExtensionsService {
  /** Each app's module registers what it owns (Reviews: its reviews and photos). */
  private readonly purgers = new Map<AppKey, PurgeFn>();
  /** What an app sets up on its first install (Reviews: its blocks in the store's themes). */
  private readonly setups = new Map<AppKey, PurgeFn>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  registerPurger(key: AppKey, fn: PurgeFn): void {
    this.purgers.set(key, fn);
  }

  /** Runs in the install transaction, the first time only (not on a reinstall). */
  registerFirstInstall(key: AppKey, fn: PurgeFn): void {
    this.setups.set(key, fn);
  }

  /** The catalog entry, or 404 for an unknown key. */
  definition(key: string): AppDefinition {
    const app = findApp(key);
    if (!app || !isAppAvailable(app, process.env.CARTFORGE_PREVIEW_APPS))
      throw AppException.notFound("App");
    return app;
  }

  async list(storeId: string): Promise<StoreAppView[]> {
    const rows = await this.prisma.storeApp.findMany({ where: { store_id: storeId } });
    const available = APP_CATALOG.filter((app) =>
      isAppAvailable(app, process.env.CARTFORGE_PREVIEW_APPS),
    );
    return available.map((app) =>
      this.view(
        app,
        rows.find((r) => r.app_key === app.key),
      ),
    );
  }

  async get(storeId: string, key: string): Promise<StoreAppDetail> {
    const app = this.definition(key);
    const row = await this.prisma.storeApp.findUnique({
      where: { store_id_app_key: { store_id: storeId, app_key: app.key } },
    });
    return this.detail(app, row ?? undefined);
  }

  /** True when the store has the app installed (used by app endpoints and the storefront). */
  async isInstalled(storeId: string, key: AppKey): Promise<boolean> {
    const row = await this.prisma.storeApp.findUnique({
      where: { store_id_app_key: { store_id: storeId, app_key: key } },
      select: { status: true },
    });
    return row?.status === "installed";
  }

  /** An installed app's settings with defaults filled in; null when it isn't installed. */
  async settingsOf(storeId: string, key: AppKey): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.storeApp.findUnique({
      where: { store_id_app_key: { store_id: storeId, app_key: key } },
      select: { status: true, settings: true },
    });
    return row?.status === "installed" ? readAppSettings(key, row.settings) : null;
  }

  /** Keys of the apps installed on the store (for the storefront). */
  async installedKeys(storeId: string): Promise<AppKey[]> {
    const rows = await this.prisma.storeApp.findMany({
      where: { store_id: storeId, status: "installed" },
      select: { app_key: true },
      orderBy: { app_key: "asc" },
    });
    return rows.map((r) => r.app_key as AppKey).filter((k) => APP_KEYS.includes(k));
  }

  /** Throws 404 APP_NOT_INSTALLED unless the app is installed. */
  async assertInstalled(storeId: string, key: AppKey): Promise<void> {
    if (!(await this.isInstalled(storeId, key))) throw notInstalled(key);
  }

  /** Installs the app, or reinstalls it with its kept settings. Installing twice is a no-op. */
  async install(key: string, actor: ExtensionActor): Promise<StoreAppDetail> {
    const app = this.definition(key);
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.storeApp.findUnique({
        where: { store_id_app_key: { store_id: actor.store_id, app_key: app.key } },
      });
      if (existing?.status === "installed") return existing;
      const saved = existing
        ? await tx.storeApp.update({
            where: { id: existing.id },
            data: {
              status: "installed",
              uninstalled_at: null,
              installed_at: new Date(),
              installed_by: actor.user_id,
            },
          })
        : await tx.storeApp.create({
            data: {
              store_id: actor.store_id,
              app_key: app.key,
              settings: APP_SETTINGS_SCHEMAS[app.key].parse({}) as Prisma.InputJsonValue,
              installed_by: actor.user_id,
            },
          });
      if (!existing) await this.setups.get(app.key)?.(tx, actor.store_id);
      await this.record(tx, "app.installed", saved, actor, { reinstall: Boolean(existing) });
      return saved;
    });
    return this.detail(app, row);
  }

  async uninstall(key: string, actor: ExtensionActor): Promise<StoreAppDetail> {
    const app = this.definition(key);
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.storeApp.findUnique({
        where: { store_id_app_key: { store_id: actor.store_id, app_key: app.key } },
      });
      if (!existing || existing.status !== "installed") throw notInstalled(app.key);
      const saved = await tx.storeApp.update({
        where: { id: existing.id },
        data: { status: "uninstalled", uninstalled_at: new Date() },
      });
      // The app contract: the app's tokens for this store end now, not when they run out.
      await tx.appApiToken.updateMany({
        where: { store_id: actor.store_id, app_key: app.key, revoked_at: null },
        data: { revoked_at: new Date() },
      });
      await this.record(tx, "app.uninstalled", saved, actor, {});
      return saved;
    });
    return this.detail(app, row);
  }

  /** Merges a validated partial change into the app's settings. */
  async updateSettings(
    key: string,
    patch: Record<string, unknown>,
    actor: ExtensionActor,
  ): Promise<StoreAppDetail> {
    const app = this.definition(key);
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.storeApp.findUnique({
        where: { store_id_app_key: { store_id: actor.store_id, app_key: app.key } },
      });
      if (!existing || existing.status !== "installed") throw notInstalled(app.key);
      const before = readAppSettings(app.key, existing.settings);
      const after = { ...before, ...patch };
      const changed = Object.keys(patch).filter((k) => before[k] !== after[k]);
      if (!changed.length) return existing;
      const saved = await tx.storeApp.update({
        where: { id: existing.id },
        data: { settings: after as Prisma.InputJsonValue },
      });
      await this.audit.recordIn(tx, {
        action: "app.settings_updated",
        resource_type: "store_app",
        resource_id: saved.id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: {
          app_key: app.key,
          changes: Object.fromEntries(
            changed.map((k) => [k, { from: before[k], to: after[k] }]),
          ) as Prisma.InputJsonValue,
        },
        request_id: actor.request_id,
      });
      return saved;
    });
    return this.detail(app, row);
  }

  /**
   * Deletes apps (and their data) uninstalled more than 30 days ago. Run by cron.
   * Each store app is its own transaction so one failure doesn't block the rest.
   */
  async purgeExpired(now = new Date()): Promise<number> {
    // App API tokens last an hour; a day later they are only clutter.
    await this.prisma.appApiToken.deleteMany({
      where: { expires_at: { lt: new Date(now.getTime() - DAY_MS) } },
    });
    const cutoff = new Date(now.getTime() - APP_DATA_RETENTION_DAYS * DAY_MS);
    const due = await this.prisma.storeApp.findMany({
      where: { status: "uninstalled", uninstalled_at: { lt: cutoff } },
      take: 100,
    });
    let purged = 0;
    for (const row of due) {
      const key = findApp(row.app_key)?.key;
      await this.prisma.$transaction(async (tx) => {
        // Delete the install row first, only if still uninstalled: the delete locks
        // it, so a reinstall in the meantime wins and its data is left alone.
        const { count } = await tx.storeApp.deleteMany({
          where: { id: row.id, status: "uninstalled" },
        });
        if (!count) return;
        const purge = key ? this.purgers.get(key) : undefined;
        if (purge) await purge(tx, row.store_id);
        await this.audit.recordIn(tx, {
          action: "app.data_deleted",
          resource_type: "store_app",
          resource_id: row.id,
          store_id: row.store_id,
          actor_user_id: null,
          metadata: { app_key: row.app_key },
        });
        purged += count;
      });
    }
    return purged;
  }

  private async record(
    tx: Prisma.TransactionClient,
    action: "app.installed" | "app.uninstalled",
    row: StoreApp,
    actor: ExtensionActor,
    metadata: Record<string, boolean>,
  ) {
    await this.audit.recordIn(tx, {
      action,
      resource_type: "store_app",
      resource_id: row.id,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      metadata: { app_key: row.app_key, ...metadata },
      request_id: actor.request_id,
    });
    await this.outbox.emit(tx, {
      store_id: actor.store_id,
      event_type: action,
      resource_type: "store_app",
      resource_id: row.id,
      payload: { app_key: row.app_key },
    });
  }

  private view(app: AppDefinition, row: StoreApp | undefined): StoreAppView {
    const installed = row?.status === "installed";
    return {
      key: app.key,
      name: app.name,
      tagline: app.tagline,
      category: app.category,
      pricing: app.pricing,
      installed,
      installed_at: installed && row ? row.installed_at.toISOString() : null,
      data_kept_until:
        row?.status === "uninstalled" && row.uninstalled_at
          ? new Date(row.uninstalled_at.getTime() + APP_DATA_RETENTION_DAYS * DAY_MS).toISOString()
          : null,
    };
  }

  private detail(app: AppDefinition, row: StoreApp | undefined): StoreAppDetail {
    const view = this.view(app, row);
    return {
      ...view,
      description: app.description,
      features: app.features,
      access: app.access,
      tabs: app.tabs,
      settings: view.installed && row ? readAppSettings(app.key, row.settings) : null,
    };
  }
}

function notInstalled(key: AppKey) {
  const name = findApp(key)?.name ?? "This app";
  return new AppException(
    APP_ERROR_CODES.APP_NOT_INSTALLED,
    `${name} isn't installed in this store.`,
    HttpStatus.NOT_FOUND,
  );
}
