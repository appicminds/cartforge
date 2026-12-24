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
  type CollectionLabelsView,
  type DetailResponse,
  type LabelView,
  type ProductLabelsView,
} from "@cartforge/types";
import {
  bulkLabelSchema,
  collectionLabelsSchema,
  labelOrderSchema,
  labelSchema,
  productLabelsSchema,
  type BulkLabelInput,
  type CollectionLabelsInput,
  type LabelInput,
  type ProductLabelsInput,
} from "@cartforge/validation";
import { ApiZodBody } from "../common/openapi";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { LabelsService } from "./labels.service";
import type { CatalogActor } from "./categories.service";

const uuid = (what: string) =>
  new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound(what) });

@ApiTags("labels")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@InvalidatesStorefront()
@Controller("labels")
export class LabelsController {
  constructor(private readonly labels: LabelsService) {}

  private actor(auth: AuthContext, store: StoreContext, req: Request): CatalogActor {
    return { store_id: store.store_id, user_id: auth.user_id, request_id: String(req.id) };
  }

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Product labels (Exclusive, New to sale…), in rank order" })
  async list(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: LabelView[]; request_id: string }> {
    return { data: await this.labels.list(store.store_id), request_id: String(req.id) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Add a label to the store's list" })
  @ApiZodBody(labelSchema)
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(labelSchema)) body: LabelInput,
    @Req() req: Request,
  ): Promise<DetailResponse<LabelView>> {
    return {
      data: await this.labels.create(body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Put("order")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Rank of labels (first wins when a product would get more than two)" })
  @ApiZodBody(labelOrderSchema)
  async reorder(
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(labelOrderSchema)) body: { ids: string[] },
    @Req() req: Request,
  ): Promise<{ data: LabelView[]; request_id: string }> {
    return {
      data: await this.labels.reorder(store.store_id, body.ids),
      request_id: String(req.id),
    };
  }

  @Post("bulk")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Add a label to, or remove it from, many products" })
  @ApiZodBody(bulkLabelSchema)
  async bulk(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(bulkLabelSchema)) body: BulkLabelInput,
    @Req() req: Request,
  ): Promise<{ data: { updated: number; skipped: number }; request_id: string }> {
    return {
      data: await this.labels.bulk(body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get("collections/:collectionId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Labels shown on every product in a collection" })
  async forCollection(
    @CurrentStore() store: StoreContext,
    @Param("collectionId", uuid("Collection")) collectionId: string,
    @Req() req: Request,
  ): Promise<DetailResponse<CollectionLabelsView>> {
    return {
      data: await this.labels.forCollection(store.store_id, collectionId),
      request_id: String(req.id),
    };
  }

  @Put("collections/:collectionId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Choose the labels shown on every product in a collection" })
  @ApiZodBody(collectionLabelsSchema)
  async setForCollection(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("collectionId", uuid("Collection")) collectionId: string,
    @Body(new ZodValidationPipe(collectionLabelsSchema)) body: CollectionLabelsInput,
    @Req() req: Request,
  ): Promise<DetailResponse<CollectionLabelsView>> {
    return {
      data: await this.labels.setForCollection(collectionId, body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get("products/:productId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Labels picked on a product and what shoppers see" })
  async forProduct(
    @CurrentStore() store: StoreContext,
    @Param("productId", uuid("Product")) productId: string,
    @Req() req: Request,
  ): Promise<DetailResponse<ProductLabelsView>> {
    return {
      data: await this.labels.forProduct(store.store_id, productId),
      request_id: String(req.id),
    };
  }

  @Put("products/:productId")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Pick up to two labels for a product" })
  @ApiZodBody(productLabelsSchema)
  async setForProduct(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("productId", uuid("Product")) productId: string,
    @Body(new ZodValidationPipe(productLabelsSchema)) body: ProductLabelsInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ProductLabelsView>> {
    return {
      data: await this.labels.setForProduct(productId, body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "One label" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("id", uuid("Label")) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<LabelView>> {
    return { data: await this.labels.get(store.store_id, id), request_id: String(req.id) };
  }

  @Put(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Rename, restyle, switch on or off, or set collection rules" })
  @ApiZodBody(labelSchema)
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid("Label")) id: string,
    @Body(new ZodValidationPipe(labelSchema)) body: LabelInput,
    @Req() req: Request,
  ): Promise<DetailResponse<LabelView>> {
    return {
      data: await this.labels.update(id, body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Delete a label (automatic labels are switched off instead)" })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid("Label")) id: string,
    @Req() req: Request,
  ): Promise<{ data: { id: string; deleted: true }; request_id: string }> {
    await this.labels.remove(id, this.actor(auth, store, req));
    return { data: { id, deleted: true }, request_id: String(req.id) };
  }
}
