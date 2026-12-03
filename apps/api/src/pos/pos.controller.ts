import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import {
  PERMISSIONS,
  POS_DEVICE_HEADER,
  POS_ERROR_CODES,
  type DetailResponse,
  type PosActivity,
  type PosChannelReport,
  type PosDeviceSummary,
  type PosLocationStock,
  type PosReorderRow,
  type PosSalesReport,
  type PosShiftRow,
  type PosTaxReport,
  type PosBootstrap,
  type PosCatalog,
  type PosCustomer,
  type PosOrderLookup,
  type PosFlag,
  type PosPairResult,
  type PosPairingCode,
  type PosRegisterSummary,
  type PosStaffRow,
  type PosSyncResult,
  type PosPayIntent,
} from "@cartforge/types";
import {
  catalogQuerySchema,
  pairSchema,
  posCustomerInputSchema,
  posCustomerQuerySchema,
  posFlagListQuerySchema,
  posOrderLookupSchema,
  posReorderQuerySchema,
  posReportQuerySchema,
  posStaffSetSchema,
  posSyncSchema,
  registerCreateSchema,
  registerUpdateSchema,
  type CatalogQuery,
  type PairInput,
  type PosCustomerInput,
  type PosCustomerQuery,
  type PosFlagListQuery,
  type PosOrderLookupQuery,
  type PosReorderQuery,
  type PosReportQuery,
  type PosStaffSet,
  type PosSyncInput,
  type RegisterCreate,
  type RegisterUpdate,
  posPayIntentCreateSchema,
  type PosPayIntentCreate,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, Public, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import { ApiZodBody } from "../common/openapi";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import type { InventoryActor } from "../inventory/inventory.service";
import { PrismaService } from "../prisma/prisma.service";
import { PosPayService } from "../commerce/payments/pos-pay.service";
import { PosDeviceGuard } from "./device.guard";
import { PosAdminService } from "./pos-admin.service";
import { PosCustomersService } from "./pos-customers.service";
import { PosDeviceService } from "./pos-device.service";
import { PosReportsService } from "./pos-reports.service";
import { PosSyncService } from "./pos-sync.service";

const uuid = (code: string, message: string) =>
  new ParseUUIDPipe({
    exceptionFactory: () => new AppException(code, message, HttpStatus.NOT_FOUND),
  });
const registerId = uuid(POS_ERROR_CODES.REGISTER_NOT_FOUND, "Register not found.");
const anyId = uuid("NOT_FOUND", "Not found.");

const listQuery = z.object({
  include_archived: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

const actorOf = (auth: AuthContext, store: StoreContext, req: Request): InventoryActor => ({
  store_id: store.store_id,
  user_id: auth.user_id,
  request_id: String(req.id),
});

/** Admin: registers, devices, staff PINs and sync flags (docs/POS.md). */
@ApiTags("pos")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller("pos")
export class PosAdminController {
  constructor(private readonly pos: PosAdminService) {}

  @Get("registers")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Registers with their paired devices" })
  async registers(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(listQuery)) q: z.output<typeof listQuery>,
    @Req() req: Request,
  ): Promise<{ data: PosRegisterSummary[]; request_id: string }> {
    return {
      data: await this.pos.listRegisters(store.store_id, q.include_archived),
      request_id: String(req.id),
    };
  }

  @Post("registers")
  @HttpCode(201)
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Add a register at a location" })
  @ApiZodBody(registerCreateSchema)
  async createRegister(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(registerCreateSchema)) body: RegisterCreate,
    @Req() req: Request,
  ): Promise<DetailResponse<PosRegisterSummary>> {
    const data = await this.pos.createRegister(body, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Get("registers/:id")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "One register" })
  async register(
    @CurrentStore() store: StoreContext,
    @Param("id", registerId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<PosRegisterSummary>> {
    return { data: await this.pos.getRegister(store.store_id, id), request_id: String(req.id) };
  }

  @Patch("registers/:id")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Change a register (paired devices pick it up at their next refresh)" })
  @ApiZodBody(registerUpdateSchema)
  async updateRegister(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", registerId) id: string,
    @Body(new ZodValidationPipe(registerUpdateSchema)) body: RegisterUpdate,
    @Req() req: Request,
  ): Promise<DetailResponse<PosRegisterSummary>> {
    const data = await this.pos.updateRegister(id, body, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Post("registers/:id/archive")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Archive a register and sign out its devices" })
  async archiveRegister(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", registerId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<PosRegisterSummary>> {
    const data = await this.pos.archiveRegister(id, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Post("registers/:id/pairing-code")
  @HttpCode(201)
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "One-time code (15 minutes) to pair a device with this register" })
  async pairingCode(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", registerId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<PosPairingCode>> {
    const data = await this.pos.createPairingCode(id, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Post("devices/:id/revoke")
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Sign a device out for good (lost or replaced)" })
  async revoke(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", anyId) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.pos.revokeDevice(id, actorOf(auth, store, req));
  }

  @Post("devices/:id/refresh")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Ask a device to reload its settings, catalog and app" })
  async refreshDevice(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", anyId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<PosDeviceSummary>> {
    const data = await this.pos.requestRefresh(id, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Get("staff")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Team members and their POS PINs" })
  async staff(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: PosStaffRow[]; request_id: string }> {
    return { data: await this.pos.listStaff(store.store_id), request_id: String(req.id) };
  }

  @Put("staff")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Set someone's POS PIN and the registers they may use" })
  @ApiZodBody(posStaffSetSchema)
  async setStaff(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(posStaffSetSchema)) body: PosStaffSet,
    @Req() req: Request,
  ): Promise<DetailResponse<PosStaffRow>> {
    const data = await this.pos.setStaff(body, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Delete("staff/:userId")
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Remove someone's POS PIN" })
  async removeStaff(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("userId", anyId) userId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.pos.removeStaff(userId, actorOf(auth, store, req));
  }

  @Get("flags")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Offline sales a manager should look at (status=open|resolved)" })
  async flags(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(posFlagListQuerySchema)) q: PosFlagListQuery,
    @Req() req: Request,
  ): Promise<{ data: PosFlag[]; request_id: string }> {
    return { data: await this.pos.listFlags(store.store_id, q.status), request_id: String(req.id) };
  }

  @Get("activity")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Voided sales and manager approvals at registers, newest first" })
  async activity(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: PosActivity[]; request_id: string }> {
    return { data: await this.pos.activity(store.store_id), request_id: String(req.id) };
  }

  @Post("flags/:id/resolve")
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Mark a sync flag as looked at" })
  async resolve(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", anyId) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.pos.resolveFlag(id, actorOf(auth, store, req));
  }
}

/**
 * The register app's endpoints. No session cookie: a paired device sends its token in
 * the X-Pos-Device-Token header (pairing itself only needs the one-time code).
 */
@ApiTags("pos-device")
@ApiHeader({ name: POS_DEVICE_HEADER, required: false, description: "Device token" })
/** Reports (POS-3): sales, channels, tax, shifts and stock per shop. */
@ApiTags("pos")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller("pos/reports")
export class PosReportsController {
  constructor(private readonly reports: PosReportsService) {}

  @Get("sales")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "In-store sales by day, shop, register, cashier, tender or product" })
  async sales(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(posReportQuerySchema)) q: PosReportQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<PosSalesReport>> {
    return { data: await this.reports.sales(store.store_id, q), request_id: String(req.id) };
  }

  @Get("channels")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Online orders and in-store sales per day" })
  async channels(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(posReportQuerySchema)) q: PosReportQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<PosChannelReport>> {
    return { data: await this.reports.channels(store.store_id, q), request_id: String(req.id) };
  }

  @Get("tax")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Tax collected by rate, online and in store" })
  async tax(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(posReportQuerySchema)) q: PosReportQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<PosTaxReport>> {
    return { data: await this.reports.tax(store.store_id, q), request_id: String(req.id) };
  }

  @Get("shifts")
  @RequirePermissions(PERMISSIONS.POS_MANAGE)
  @ApiOperation({ summary: "Shift history with cash differences" })
  async shifts(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(posReportQuerySchema)) q: PosReportQuery,
    @Req() req: Request,
  ): Promise<{ data: PosShiftRow[]; request_id: string }> {
    return { data: await this.reports.shifts(store.store_id, q), request_id: String(req.id) };
  }

  @Get("stock")
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "Low and sold-out items per shop" })
  async stock(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: PosLocationStock[]; request_id: string }> {
    return { data: await this.reports.stockByLocation(store.store_id), request_id: String(req.id) };
  }

  @Get("reorder")
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "What to reorder at a shop" })
  async reorder(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(posReorderQuerySchema)) q: PosReorderQuery,
    @Req() req: Request,
  ): Promise<{ data: PosReorderRow[]; request_id: string }> {
    return {
      data: await this.reports.reorder(store.store_id, q.location_id),
      request_id: String(req.id),
    };
  }
}

@Controller("pos/device")
export class PosDeviceController {
  constructor(
    private readonly devices: PosDeviceService,
    private readonly syncer: PosSyncService,
    private readonly customers: PosCustomersService,
    private readonly prisma: PrismaService,
    private readonly pay: PosPayService,
  ) {}

  @Post("pay-intents")
  @Public()
  @UseGuards(PosDeviceGuard)
  @HttpCode(201)
  @ApiOperation({ summary: "Make a pay-by-phone QR for a sale (JazzCash/Easypaisa, POS-4)" })
  @ApiZodBody(posPayIntentCreateSchema)
  async createPayIntent(
    @Body(new ZodValidationPipe(posPayIntentCreateSchema)) body: PosPayIntentCreate,
    @Req() req: Request,
  ): Promise<DetailResponse<PosPayIntent>> {
    return { data: await this.pay.create(req.posDevice!, body), request_id: String(req.id) };
  }

  @Get("pay-intents/:id")
  @Public()
  @UseGuards(PosDeviceGuard)
  @ApiOperation({ summary: "Has the customer paid the QR yet?" })
  async payIntent(
    @Param("id", new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Payment") }))
    id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<PosPayIntent>> {
    return { data: await this.pay.poll(req.posDevice!, id), request_id: String(req.id) };
  }

  @Post("pay-intents/:id/cancel")
  @Public()
  @UseGuards(PosDeviceGuard)
  @HttpCode(200)
  @ApiOperation({ summary: "The customer will pay another way (a paid QR stays paid)" })
  async cancelPayIntent(
    @Param("id", new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Payment") }))
    id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<PosPayIntent>> {
    return { data: await this.pay.cancel(req.posDevice!, id), request_id: String(req.id) };
  }

  @Get("orders")
  @Public()
  @UseGuards(PosDeviceGuard)
  @ApiOperation({ summary: "Find a past sale by receipt or order number, for a return" })
  async findOrder(
    @Query(new ZodValidationPipe(posOrderLookupSchema)) q: PosOrderLookupQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<PosOrderLookup>> {
    const data = await this.devices.findOrder(req.posDevice!, q.receipt);
    if (!data) throw AppException.notFound("Sale");
    return { data, request_id: String(req.id) };
  }

  @Get("customers")
  @Public()
  @UseGuards(PosDeviceGuard)
  @ApiOperation({ summary: "Find customers by phone, email or name (q, 2+ characters)" })
  async findCustomers(
    @Query(new ZodValidationPipe(posCustomerQuerySchema)) q: PosCustomerQuery,
    @Req() req: Request,
  ): Promise<{ data: PosCustomer[]; request_id: string }> {
    return {
      data: await this.customers.search(req.posDevice!.store_id, q.q),
      request_id: String(req.id),
    };
  }

  @Post("customers")
  @Public()
  @UseGuards(PosDeviceGuard)
  @HttpCode(201)
  @ApiOperation({ summary: "Add a customer at the till (or find the one with that phone/email)" })
  @ApiZodBody(posCustomerInputSchema)
  async addCustomer(
    @Body(new ZodValidationPipe(posCustomerInputSchema)) body: PosCustomerInput,
    @Req() req: Request,
  ): Promise<DetailResponse<PosCustomer>> {
    const storeId = req.posDevice!.store_id;
    const c = await this.customers.findOrCreate(this.prisma, storeId, body);
    return { data: (await this.customers.views([c.id]))[0]!, request_id: String(req.id) };
  }

  @Post("pair")
  @Public()
  @HttpCode(201)
  @ApiOperation({ summary: "Pair this device with a register using a one-time code" })
  @ApiZodBody(pairSchema)
  async pair(
    @Body(new ZodValidationPipe(pairSchema)) body: PairInput,
    @Req() req: Request,
  ): Promise<DetailResponse<PosPairResult>> {
    const data = await this.devices.pair(body, { ip: req.ip, user_agent: req.get("user-agent") });
    return { data, request_id: String(req.id) };
  }

  @Get("bootstrap")
  @Public()
  @UseGuards(PosDeviceGuard)
  @ApiOperation({ summary: "Register, shop, store, tax and staff for offline selling" })
  async bootstrap(@Req() req: Request): Promise<DetailResponse<PosBootstrap>> {
    return { data: await this.devices.bootstrap(req.posDevice!), request_id: String(req.id) };
  }

  @Get("catalog")
  @Public()
  @UseGuards(PosDeviceGuard)
  @ApiOperation({ summary: "Products for sale with stock at this shop (since=… for changes)" })
  async catalog(
    @Query(new ZodValidationPipe(catalogQuerySchema)) q: CatalogQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<PosCatalog>> {
    const data = await this.devices.catalog(req.posDevice!, q.since);
    return {
      data: { ...data, refresh_requested: req.posDevice!.refresh_requested },
      request_id: String(req.id),
    };
  }

  @Post("refreshed")
  @Public()
  @UseGuards(PosDeviceGuard)
  @HttpCode(204)
  @ApiOperation({ summary: "The register reloaded everything after a refresh request" })
  async refreshed(@Req() req: Request): Promise<void> {
    await this.prisma.posDevice.update({
      where: { id: req.posDevice!.device_id },
      data: { refresh_requested_at: null },
    });
  }

  @Post("sync")
  @Public()
  @UseGuards(PosDeviceGuard)
  @HttpCode(200)
  @ApiOperation({ summary: "Send shifts, sales and cash movements made on the register" })
  @ApiZodBody(posSyncSchema)
  async sync(
    @Body(new ZodValidationPipe(posSyncSchema)) body: PosSyncInput,
    @Req() req: Request,
  ): Promise<DetailResponse<PosSyncResult>> {
    const data = await this.syncer.sync(req.posDevice!, body.events);
    return {
      data: { ...data, refresh_requested: req.posDevice!.refresh_requested },
      request_id: String(req.id),
    };
  }
}
