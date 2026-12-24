import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Put, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { Prisma, Store } from "@cartforge/database";
import {
  PERMISSIONS,
  type DetailResponse,
  type EmailDomainView,
  type StoreAddress,
  type StoreSummary,
} from "@cartforge/types";
import {
  storeComingSoonSchema,
  storeSettingsSchema,
  type StoreComingSoonInput,
  type StoreSettingsInput,
} from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import { ApiZodBody } from "../common/openapi";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { API_ENV, type ApiEnv } from "../config/env";
import { StoreEmailDomainService } from "../mail/store-email-domain.service";
import { DomainsService } from "../platform/domains.service";
import { PrismaService } from "../prisma/prisma.service";
import { InvalidatesStorefront } from "../storefront/revalidation";
import { StoreAccessService } from "../storefront/store-access.service";

const readAddress = (json: unknown): StoreAddress | null => {
  if (!json || typeof json !== "object") return null;
  const a = json as Record<string, unknown>;
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : null);
  if (!s("address1") || !s("city") || !s("country")) return null;
  return {
    address1: s("address1")!,
    address2: s("address2"),
    city: s("city")!,
    region: s("region"),
    postal_code: s("postal_code"),
    country: s("country")!,
  };
};

/** Settings → General: the store's own details and defaults. */
@ApiTags("store")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller("store")
export class StoresController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly domains: DomainsService,
    private readonly access: StoreAccessService,
    private readonly emailDomain: StoreEmailDomainService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Settings of the store in the current scope." })
  async current(
    @CurrentStore() scope: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreSummary>> {
    const store = await this.prisma.store.findUnique({ where: { id: scope.store_id } });
    if (!store) throw AppException.notFound("Store");
    return { data: await this.view(store), request_id: String(req.id) };
  }

  @Put()
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @InvalidatesStorefront()
  @ApiZodBody(storeSettingsSchema)
  @ApiOperation({
    summary: "Update the store's details, address and defaults (Settings → General).",
  })
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() scope: StoreContext,
    @Body(new ZodValidationPipe(storeSettingsSchema)) body: StoreSettingsInput,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreSummary>> {
    const store = await this.prisma.$transaction(async (tx) => {
      const before = await tx.store.findUniqueOrThrow({ where: { id: scope.store_id } });
      const next = await tx.store.update({
        where: { id: scope.store_id },
        data: {
          name: body.name,
          contact_email: body.contact_email,
          phone: body.phone,
          ...(body.whatsapp !== undefined ? { whatsapp: body.whatsapp } : {}),
          legal_name: body.legal_name,
          business_country: body.business_country,
          address: (body.address ?? null) as Prisma.InputJsonValue | typeof Prisma.DbNull,
          timezone: body.timezone,
          unit_system: body.unit_system,
          weight_unit: body.weight_unit,
          order_prefix: body.order_prefix,
          order_suffix: body.order_suffix,
        },
      });
      const changed = (Object.keys(body) as (keyof StoreSettingsInput)[]).filter(
        (k) =>
          JSON.stringify(before[k as keyof Store] ?? null) !==
          JSON.stringify(next[k as keyof Store] ?? null),
      );
      await this.audit.recordIn(tx, {
        action: "store.settings_updated",
        resource_type: "store",
        resource_id: scope.store_id,
        store_id: scope.store_id,
        actor_user_id: auth.user_id,
        metadata: { changed },
        request_id: String(req.id),
      });
      return next;
    });
    return { data: await this.view(store), request_id: String(req.id) };
  }

  @Put("coming-soon")
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @InvalidatesStorefront()
  @ApiZodBody(storeComingSoonSchema)
  @ApiOperation({
    summary: "Turn coming-soon mode on or off, with its password and opening date.",
  })
  async comingSoon(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() scope: StoreContext,
    @Body(new ZodValidationPipe(storeComingSoonSchema)) body: StoreComingSoonInput,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreSummary>> {
    const store = await this.prisma.$transaction(async (tx) => {
      const before = await tx.store.findUniqueOrThrow({ where: { id: scope.store_id } });
      const next = await tx.store.update({
        where: { id: scope.store_id },
        data: {
          coming_soon: body.enabled,
          coming_soon_password: body.password,
          launch_at: body.launch_at ? new Date(body.launch_at) : null,
        },
      });
      await this.audit.recordIn(tx, {
        action: "store.coming_soon_updated",
        resource_type: "store",
        resource_id: scope.store_id,
        store_id: scope.store_id,
        actor_user_id: auth.user_id,
        // Never the password itself.
        metadata: {
          enabled: body.enabled,
          was_enabled: before.coming_soon,
          password_changed: before.coming_soon_password !== body.password,
          launch_at: body.launch_at,
        },
        request_id: String(req.id),
      });
      return next;
    });
    return { data: await this.view(store), request_id: String(req.id) };
  }

  @Post("coming-soon/staff-link")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({
    summary: "A link that shows the store past the coming-soon page (valid 7 days).",
  })
  async staffLink(
    @CurrentStore() scope: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<{ url: string; expires_at: string }>> {
    const pass = this.access.staffPass(scope.store_id);
    const base = await this.domains.storefrontLink(scope.store_id, "/");
    if (!base) throw AppException.notFound("Storefront address");
    const url = new URL(base);
    url.searchParams.set("access", pass.token);
    return {
      data: { url: url.toString(), expires_at: pass.expires.toISOString() },
      request_id: String(req.id),
    };
  }

  @Get("email-domain")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({
    summary: "Settings → Email: who store emails come from, and the store domain's verification.",
  })
  async emailDomainView(
    @CurrentStore() scope: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<EmailDomainView>> {
    return {
      data: await this.emailDomain.get(scope.store_id, this.env.EMAIL_FROM),
      request_id: String(req.id),
    };
  }

  @Post("email-domain")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @ApiOperation({
    summary: "Start sending from the store email: gives the DNS records for its domain.",
  })
  async emailDomainStart(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() scope: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<EmailDomainView>> {
    const data = await this.emailDomain.start(scope.store_id, this.env.EMAIL_FROM);
    await this.audit.record({
      action: "store.email_domain_added",
      resource_type: "store",
      resource_id: scope.store_id,
      store_id: scope.store_id,
      actor_user_id: auth.user_id,
      metadata: { domain: data.domain },
      request_id: String(req.id),
    });
    return { data, request_id: String(req.id) };
  }

  @Post("email-domain/check")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @ApiOperation({ summary: "Check the store domain's DNS records now." })
  async emailDomainCheck(
    @CurrentStore() scope: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<EmailDomainView>> {
    return {
      data: await this.emailDomain.check(scope.store_id, this.env.EMAIL_FROM),
      request_id: String(req.id),
    };
  }

  @Delete("email-domain")
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @ApiOperation({ summary: "Stop sending from the store email (back to the platform address)." })
  async emailDomainStop(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() scope: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<EmailDomainView>> {
    const data = await this.emailDomain.stop(scope.store_id, this.env.EMAIL_FROM);
    await this.audit.record({
      action: "store.email_domain_removed",
      resource_type: "store",
      resource_id: scope.store_id,
      store_id: scope.store_id,
      actor_user_id: auth.user_id,
      metadata: { domain: data.domain },
      request_id: String(req.id),
    });
    return { data, request_id: String(req.id) };
  }

  private async view(store: Store): Promise<StoreSummary> {
    const [domains, order] = await Promise.all([
      this.prisma.storeDomain.findMany({
        where: { store_id: store.id },
        orderBy: [{ is_primary: "desc" }, { created_at: "asc" }],
        select: { hostname: true, status: true, is_primary: true },
      }),
      this.prisma.order.findFirst({ where: { store_id: store.id }, select: { id: true } }),
    ]);
    const live = domains.find((d) => d.is_primary && d.status === "active");
    return {
      id: store.id,
      name: store.name,
      handle: store.handle,
      currency: store.currency,
      locale: store.locale,
      timezone: store.timezone,
      contact_email: store.contact_email,
      phone: store.phone,
      whatsapp: store.whatsapp,
      legal_name: store.legal_name,
      business_country: store.business_country,
      address: readAddress(store.address),
      unit_system: store.unit_system === "imperial" ? "imperial" : "metric",
      weight_unit: (["kg", "g", "lb", "oz"] as const).find((u) => u === store.weight_unit) ?? "kg",
      order_prefix: store.order_prefix,
      order_suffix: store.order_suffix,
      domain: live?.hostname ?? `${store.handle}.${this.env.PLATFORM_DOMAIN}`,
      has_orders: !!order,
      coming_soon: {
        enabled: store.coming_soon,
        password: store.coming_soon_password,
        launch_at: store.launch_at?.toISOString() ?? null,
      },
    };
  }
}
