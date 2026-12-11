import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { ApiZodBody } from "../common/openapi";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  ERROR_CODES,
  PERMISSIONS,
  type DetailResponse,
  type ImportJobView,
  type ImportKind,
  type ImportPreview,
  type Permission,
} from "@cartforge/types";
import { orderListQuerySchema, type OrderListQuery } from "@cartforge/validation";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { CsvUploadInterceptor } from "./csv-upload.interceptor";
import { ExportsService } from "./exports.service";
import { ImportsService, type ImportActor } from "./imports.service";

const KIND_PERMISSION: Record<ImportKind, Permission> = {
  products: PERMISSIONS.PRODUCTS_WRITE,
  customers: PERMISSIONS.CUSTOMERS_WRITE,
  inventory: PERMISSIONS.INVENTORY_ADJUST,
  reviews: PERMISSIONS.REVIEWS_MODERATE,
};
const startSchema = z.object({ update_existing: z.boolean().default(false) }).strict();
const CSV_BODY: Parameters<typeof ApiBody>[0] = {
  schema: {
    type: "object",
    required: ["file"],
    properties: {
      file: { type: "string", format: "binary", description: "CSV file, up to 15 MB" },
    },
  },
};
const jobId = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Import") });

@ApiTags("imports")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller()
export class ImportsController {
  constructor(
    private readonly imports: ImportsService,
    private readonly exports: ExportsService,
  ) {}

  private actor(auth: AuthContext, store: StoreContext, req: Request): ImportActor {
    return {
      store_id: store.store_id,
      user_id: auth.user_id,
      request_id: String(req.id),
      can_publish: store.permissions.has(PERMISSIONS.PRODUCTS_PUBLISH),
      can_adjust_inventory: store.permissions.has(PERMISSIONS.INVENTORY_ADJUST),
    };
  }

  private assertKind(store: StoreContext, kind: ImportKind) {
    if (!store.permissions.has(KIND_PERMISSION[kind]))
      throw new AppException(
        ERROR_CODES.FORBIDDEN,
        "You don't have permission to import these.",
        HttpStatus.FORBIDDEN,
      );
  }

  // ───────────── Imports ─────────────

  private async preview(kind: ImportKind, auth: AuthContext, store: StoreContext, req: Request) {
    this.assertKind(store, kind);
    return {
      data: await this.imports.preview(kind, req.file!, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post("imports/products/preview")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @UseInterceptors(CsvUploadInterceptor)
  @ApiConsumes("multipart/form-data")
  @ApiBody(CSV_BODY)
  @ApiOperation({
    summary: "Read a products CSV (Shopify, WooCommerce or any sheet); nothing is saved yet",
  })
  previewProducts(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ImportPreview>> {
    return this.preview("products", auth, store, req);
  }

  @Post("imports/customers/preview")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_WRITE)
  @UseInterceptors(CsvUploadInterceptor)
  @ApiConsumes("multipart/form-data")
  @ApiBody(CSV_BODY)
  @ApiOperation({ summary: "Read a customers CSV; nothing is saved yet" })
  previewCustomers(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ImportPreview>> {
    return this.preview("customers", auth, store, req);
  }

  @Post("imports/inventory/preview")
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  @UseInterceptors(CsvUploadInterceptor)
  @ApiConsumes("multipart/form-data")
  @ApiBody(CSV_BODY)
  @ApiOperation({ summary: "Read a stock counts CSV (by SKU or handle); nothing is saved yet" })
  previewInventory(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ImportPreview>> {
    return this.preview("inventory", auth, store, req);
  }

  @Post("imports/reviews/preview")
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @UseInterceptors(CsvUploadInterceptor)
  @ApiConsumes("multipart/form-data")
  @ApiBody(CSV_BODY)
  @ApiOperation({
    summary:
      "Reviews app: read a reviews CSV (Judge.me, Shopify Product Reviews, Loox, Yotpo or any sheet); nothing is saved yet",
  })
  previewReviews(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ImportPreview>> {
    return this.preview("reviews", auth, store, req);
  }

  @Get("imports/:id")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "An import's progress and problems" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("id", jobId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<ImportJobView>> {
    const job = await this.imports.get(store.store_id, id);
    this.assertKind(store, job.kind);
    return { data: job, request_id: String(req.id) };
  }

  @Post("imports/:id/start")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Start a previewed import (then call /step until it's done)" })
  @ApiZodBody(startSchema)
  async start(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", jobId) id: string,
    @Body(new ZodValidationPipe(startSchema)) body: { update_existing: boolean },
    @Req() req: Request,
  ): Promise<DetailResponse<ImportJobView>> {
    this.assertKind(store, (await this.imports.get(store.store_id, id)).kind);
    return {
      data: await this.imports.start(id, body.update_existing, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post("imports/:id/step")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Save the next rows of a running import (a few seconds of work)" })
  async step(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", jobId) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<ImportJobView>> {
    this.assertKind(store, (await this.imports.get(store.store_id, id)).kind);
    return {
      data: await this.imports.step(id, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  // ───────────── Exports ─────────────

  private send(res: Response, name: string, csv: string) {
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}_export_${day}.csv"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(csv);
  }

  @Get("exports/products.csv")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "All products as CSV (Shopify layout)" })
  async exportProducts(@CurrentStore() store: StoreContext, @Res() res: Response) {
    this.send(res, "products", await this.exports.products(store.store_id));
  }

  @Get("exports/customers.csv")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_READ)
  @ApiOperation({ summary: "All customers as CSV (Shopify layout)" })
  async exportCustomers(@CurrentStore() store: StoreContext, @Res() res: Response) {
    this.send(res, "customers", await this.exports.customers(store.store_id));
  }

  @Get("exports/orders.csv")
  @RequirePermissions(PERMISSIONS.ORDERS_READ)
  @ApiOperation({ summary: "Orders as CSV, one row per item (same filters as the orders list)" })
  async exportOrders(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(orderListQuerySchema)) q: OrderListQuery,
    @Res() res: Response,
  ) {
    this.send(res, "orders", await this.exports.orders(store.store_id, q));
  }

  @Get("exports/inventory.csv")
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: "Stock counts as CSV (Shopify inventory layout)" })
  async exportInventory(@CurrentStore() store: StoreContext, @Res() res: Response) {
    this.send(res, "inventory", await this.exports.inventory(store.store_id));
  }
}
