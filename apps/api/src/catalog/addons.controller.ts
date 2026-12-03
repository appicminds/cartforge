import { InvalidatesStorefront } from "../storefront/revalidation";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import {
  PERMISSIONS,
  type AddonGroupView,
  type DetailResponse,
  type ProductAddonView,
} from "@cartforge/types";
import {
  addonGroupSchema,
  addonOrderSchema,
  productAddonsSchema,
  type AddonGroupInput,
  type ProductAddonsInput,
} from "@cartforge/validation";
import { ApiZodBody } from "../common/openapi";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AddonsService } from "./addons.service";
import type { CatalogActor } from "./categories.service";

const uuid = (what: string) =>
  new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound(what) });

@ApiTags("addons")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@InvalidatesStorefront()
@Controller("addons")
export class AddonsController {
  constructor(private readonly addons: AddonsService) {}

  private actor(auth: AuthContext, store: StoreContext, req: Request): CatalogActor {
    return { store_id: store.store_id, user_id: auth.user_id, request_id: String(req.id) };
  }

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Add-on groups (e.g. Sheila) with their options" })
  async list(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: AddonGroupView[]; request_id: string }> {
    return { data: await this.addons.list(store.store_id), request_id: String(req.id) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Create an add-on group" })
  @ApiZodBody(addonGroupSchema)
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(addonGroupSchema)) body: AddonGroupInput,
    @Req() req: Request,
  ): Promise<DetailResponse<AddonGroupView>> {
    return {
      data: await this.addons.create(body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Put("order")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Order of add-on groups on product pages" })
  @ApiZodBody(addonOrderSchema)
  async reorder(
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(addonOrderSchema)) body: { ids: string[] },
    @Req() req: Request,
  ): Promise<{ data: AddonGroupView[]; request_id: string }> {
    return {
      data: await this.addons.reorder(store.store_id, body.ids),
      request_id: String(req.id),
    };
  }

  @Get("products/:productId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Add-on groups and whether each shows on this product" })
  async forProduct(
    @CurrentStore() store: StoreContext,
    @Param("productId", uuid("Product")) productId: string,
    @Req() req: Request,
  ): Promise<{ data: ProductAddonView[]; request_id: string }> {
    return {
      data: await this.addons.forProduct(store.store_id, productId),
      request_id: String(req.id),
    };
  }

  @Put("products/:productId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Switch an add-on group on or off for this product" })
  @ApiZodBody(productAddonsSchema)
  async setForProduct(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("productId", uuid("Product")) productId: string,
    @Body(new ZodValidationPipe(productAddonsSchema)) body: ProductAddonsInput,
    @Req() req: Request,
  ): Promise<{ data: ProductAddonView[]; request_id: string }> {
    return {
      data: await this.addons.setForProduct(productId, body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "One add-on group" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("id", uuid("Add-on")) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<AddonGroupView>> {
    return { data: await this.addons.get(store.store_id, id), request_id: String(req.id) };
  }

  @Put(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Update an add-on group and its options" })
  @ApiZodBody(addonGroupSchema)
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid("Add-on")) id: string,
    @Body(new ZodValidationPipe(addonGroupSchema)) body: AddonGroupInput,
    @Req() req: Request,
  ): Promise<DetailResponse<AddonGroupView>> {
    return {
      data: await this.addons.update(id, body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Delete an add-on group (past orders keep what was bought)" })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid("Add-on")) id: string,
    @Req() req: Request,
  ): Promise<{ data: { id: string; deleted: true }; request_id: string }> {
    await this.addons.remove(id, this.actor(auth, store, req));
    return { data: { id, deleted: true }, request_id: String(req.id) };
  }
}
