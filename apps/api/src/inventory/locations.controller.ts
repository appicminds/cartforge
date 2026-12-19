import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { PERMISSIONS, type DetailResponse, type LocationView } from "@cartforge/types";
import {
  locationCreateSchema,
  locationUpdateSchema,
  type LocationCreate,
  type LocationUpdate,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import { ApiZodBody } from "../common/openapi";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { InvalidatesStorefront } from "../storefront/revalidation";
import { LocationsService } from "./locations.service";

@ApiTags("inventory")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller("locations")
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "Stock locations (main first), with units on hand at each" })
  async list(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<LocationView[]>> {
    return { data: await this.locations.list(store.store_id), request_id: String(req.id) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @ApiOperation({ summary: "Add a location" })
  @ApiZodBody(locationCreateSchema)
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(locationCreateSchema)) body: LocationCreate,
    @Req() req: Request,
  ): Promise<DetailResponse<LocationView>> {
    const data = await this.locations.create(body, {
      store_id: store.store_id,
      user_id: auth.user_id,
      request_id: String(req.id),
    });
    return { data, request_id: String(req.id) };
  }

  @Patch(":id")
  @InvalidatesStorefront()
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @ApiOperation({
    summary:
      "Rename, make main, deactivate (needs no stock) or stop fulfilling online orders at a location",
  })
  @ApiZodBody(locationUpdateSchema)
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Location") }))
    id: string,
    @Body(new ZodValidationPipe(locationUpdateSchema)) body: LocationUpdate,
    @Req() req: Request,
  ): Promise<DetailResponse<LocationView>> {
    const data = await this.locations.update(id, body, {
      store_id: store.store_id,
      user_id: auth.user_id,
      request_id: String(req.id),
    });
    return { data, request_id: String(req.id) };
  }
}
