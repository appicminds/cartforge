import { InvalidatesStorefront } from "../storefront/revalidation";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import {
  PERMISSIONS,
  type DetailResponse,
  type InventoryLocationSummary,
  type ListResponse,
  type LocationLevel,
  type StockTransferSummary,
} from "@cartforge/types";
import {
  levelsQuerySchema,
  locationCreateSchema,
  locationListQuerySchema,
  locationUpdateSchema,
  stockTransferSchema,
  transferListQuerySchema,
  type LevelsQuery,
  type LocationCreate,
  type LocationListQuery,
  type LocationUpdate,
  type StockTransferInput,
  type TransferListQuery,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { ApiZodBody } from "../common/openapi";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import type { InventoryActor } from "./inventory.service";
import { LocationsService } from "./locations.service";
import { TransfersService } from "./transfers.service";

const locationId = new ParseUUIDPipe({ exceptionFactory: () => LocationsService.notFound() });

const actorOf = (auth: AuthContext, store: StoreContext, req: Request): InventoryActor => ({
  store_id: store.store_id,
  user_id: auth.user_id,
  request_id: String(req.id),
});

@ApiTags("inventory")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@InvalidatesStorefront()
@Controller("inventory")
export class LocationsController {
  constructor(
    private readonly locations: LocationsService,
    private readonly transfers: TransfersService,
  ) {}

  @Get("locations")
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "Stock locations (default first). include_archived=true for all" })
  async list(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(locationListQuerySchema)) q: LocationListQuery,
    @Req() req: Request,
  ): Promise<{ data: InventoryLocationSummary[]; request_id: string }> {
    return {
      data: await this.locations.list(store.store_id, q.include_archived),
      request_id: String(req.id),
    };
  }

  @Post("locations")
  @HttpCode(201)
  @RequirePermissions(PERMISSIONS.LOCATIONS_WRITE)
  @ApiOperation({ summary: "Add a shop or warehouse" })
  @ApiZodBody(locationCreateSchema)
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(locationCreateSchema)) body: LocationCreate,
    @Req() req: Request,
  ): Promise<DetailResponse<InventoryLocationSummary>> {
    const data = await this.locations.create(body, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Get("locations/:id")
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "One location" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("id", locationId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<InventoryLocationSummary>> {
    return { data: await this.locations.get(store.store_id, id), request_id: String(req.id) };
  }

  @Patch("locations/:id")
  @RequirePermissions(PERMISSIONS.LOCATIONS_WRITE)
  @ApiOperation({ summary: "Rename a location or change its kind, code or address" })
  @ApiZodBody(locationUpdateSchema)
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", locationId) id: string,
    @Body(new ZodValidationPipe(locationUpdateSchema)) body: LocationUpdate,
    @Req() req: Request,
  ): Promise<DetailResponse<InventoryLocationSummary>> {
    const data = await this.locations.update(id, body, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Post("locations/:id/archive")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.LOCATIONS_WRITE)
  @ApiOperation({
    summary: "Archive a location (not the default, and only once it holds no stock)",
  })
  async archive(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", locationId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<InventoryLocationSummary>> {
    const data = await this.locations.archive(id, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Post("locations/:id/restore")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.LOCATIONS_WRITE)
  @ApiOperation({ summary: "Restore an archived location" })
  async restore(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", locationId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<InventoryLocationSummary>> {
    const data = await this.locations.restore(id, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Post("locations/:id/make-default")
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.LOCATIONS_WRITE)
  @ApiOperation({ summary: "Make this the default location (online orders take stock from it)" })
  async makeDefault(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", locationId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<InventoryLocationSummary>> {
    const data = await this.locations.makeDefault(id, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }

  @Get("levels")
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "One variant's stock at every active location" })
  async levels(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(levelsQuerySchema)) q: LevelsQuery,
    @Req() req: Request,
  ): Promise<{ data: LocationLevel[]; request_id: string }> {
    return {
      data: await this.locations.levels(store.store_id, q.variant_id),
      request_id: String(req.id),
    };
  }

  @Get("transfers")
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "Stock transfers, newest first (location_id: from or to)" })
  async transfersList(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(transferListQuerySchema)) q: TransferListQuery,
    @Req() req: Request,
  ): Promise<ListResponse<StockTransferSummary>> {
    return { ...(await this.transfers.list(store.store_id, q)), request_id: String(req.id) };
  }

  @Post("transfers")
  @HttpCode(201)
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  @ApiOperation({ summary: "Move stock from one location to another (applied at once)" })
  @ApiZodBody(stockTransferSchema)
  async transfer(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(stockTransferSchema)) body: StockTransferInput,
    @Req() req: Request,
  ): Promise<DetailResponse<StockTransferSummary>> {
    const data = await this.transfers.create(body, actorOf(auth, store, req));
    return { data, request_id: String(req.id) };
  }
}
