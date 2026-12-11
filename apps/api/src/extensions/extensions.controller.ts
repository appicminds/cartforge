import { timingSafeEqual } from "node:crypto";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Req,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import {
  PERMISSIONS,
  type DetailResponse,
  type StoreAppDetail,
  type StoreAppView,
} from "@cartforge/types";
import { appSettingsPatchSchema } from "@cartforge/validation";
import { CurrentAuth, CurrentStore, Public, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import { ApiZodBody } from "../common/openapi";
import type { AuthContext, StoreContext } from "../common/request-context";
import { InvalidatesStorefront } from "../storefront/revalidation";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { API_ENV, type ApiEnv } from "../config/env";
import { ExtensionsService, type ExtensionActor } from "./extensions.service";

const actor = (auth: AuthContext, store: StoreContext, req: Request): ExtensionActor => ({
  store_id: store.store_id,
  user_id: auth.user_id,
  request_id: String(req.id),
});

/** Admin → Apps: the App Store and this store's installed apps (docs/APPS.md §2). */
@ApiTags("apps")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller("apps")
export class ExtensionsController {
  constructor(private readonly extensions: ExtensionsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Every app in the App Store, with whether this store has it" })
  async list(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: StoreAppView[]; request_id: string }> {
    return { data: await this.extensions.list(store.store_id), request_id: String(req.id) };
  }

  @Get(":key")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "One app: what it does, its tabs, and its settings when installed" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("key") key: string,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreAppDetail>> {
    return { data: await this.extensions.get(store.store_id, key), request_id: String(req.id) };
  }

  @Post(":key/install")
  @InvalidatesStorefront()
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Install an app (or reinstall it with its kept data)" })
  async install(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("key") key: string,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreAppDetail>> {
    return {
      data: await this.extensions.install(key, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete(":key")
  @InvalidatesStorefront()
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Uninstall an app; its data is kept for 30 days" })
  async uninstall(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("key") key: string,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreAppDetail>> {
    return {
      data: await this.extensions.uninstall(key, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  // Settings such as who may write reviews change what the storefront shows.
  @InvalidatesStorefront()
  @Patch(":key/settings")
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Change some of an installed app's settings" })
  @ApiZodBody(appSettingsPatchSchema("reviews"), "Reviews settings (each app has its own)")
  async updateSettings(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("key") key: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreAppDetail>> {
    const app = this.extensions.definition(key);
    const patch = new ZodValidationPipe(appSettingsPatchSchema(app.key)).transform(body) as Record<
      string,
      unknown
    >;
    return {
      data: await this.extensions.updateSettings(app.key, patch, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }
}

/** Deletes the data of apps uninstalled more than 30 days ago (Bearer `CRON_SECRET`). */
@ApiTags("internal")
@Public()
@Controller("internal/cron")
export class ExtensionsCronController {
  constructor(
    private readonly extensions: ExtensionsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Get("apps")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Delete data of apps uninstalled over 30 days ago (cron)" })
  async run(@Req() req: Request): Promise<{ data: { purged: number } }> {
    const secret = this.env.CRON_SECRET;
    const given = Buffer.from(req.get("authorization") ?? "");
    const want = Buffer.from(`Bearer ${secret ?? ""}`);
    if (!secret || given.length !== want.length || !timingSafeEqual(given, want))
      throw AppException.notFound("Resource");
    return { data: { purged: await this.extensions.purgeExpired() } };
  }
}
