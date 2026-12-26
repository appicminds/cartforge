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
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  PERMISSIONS,
  type DetailResponse,
  type WishlistDashboard,
  type WishlistEmailPreview,
  type WishlistRequestView,
  type WishlistWantedProduct,
} from "@cartforge/types";
import {
  wishlistDashboardQuerySchema,
  wishlistEmailDraftSchema,
  wishlistRequestsQuerySchema,
  wishlistWantedQuerySchema,
  type WishlistDashboardQuery,
  type WishlistEmailDraft,
  type WishlistRequestsQuery,
  type WishlistWantedQuery,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, RequirePermissions } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody } from "@cartforge/server-kit/openapi";
import type { AuthContext, StoreContext } from "@cartforge/server-kit/request-context";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { RequiresApp } from "@cartforge/server-kit/requires-app";
import { WishlistDashboardService } from "./wishlist-dashboard.service";
import { WishlistEmailEditorService } from "./wishlist-email-editor.service";
import { WishlistService } from "./wishlist.service";

const productUuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Product") });

/** Apps → Wishlist (docs/APPS.md §8). Only while the store has the app installed. */
@ApiTags("wishlist")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@RequiresApp("wishlist")
@Controller("wishlist")
export class WishlistController {
  constructor(
    private readonly wishlist: WishlistService,
    private readonly dashboard: WishlistDashboardService,
    private readonly emailEditor: WishlistEmailEditorService,
  ) {}

  @Get("dashboard")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Dashboard: metrics against the period before, most wanted, checklist" })
  async dashboardView(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(wishlistDashboardQuerySchema)) query: WishlistDashboardQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<WishlistDashboard>> {
    return { data: await this.dashboard.get(store.store_id, query), request_id: String(req.id) };
  }

  @Get("most-wanted")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Products by saves and waiting requests, with stock" })
  async mostWanted(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(wishlistWantedQuerySchema)) query: WishlistWantedQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<WishlistWantedProduct[]>> {
    return {
      data: await this.wishlist.mostWanted(store.store_id, query),
      request_id: String(req.id),
    };
  }

  @Post("most-wanted/:productId/notify")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.WISHLIST_MANAGE)
  @ApiOperation({ summary: "Email everyone waiting for the sizes that are back now" })
  async notifyNow(
    @CurrentStore() store: StoreContext,
    @Param("productId", productUuid) productId: string,
    @Req() req: Request,
  ): Promise<DetailResponse<{ sent: number }>> {
    return {
      data: await this.wishlist.notifyNow(store.store_id, productId),
      request_id: String(req.id),
    };
  }

  @Get("requests")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_READ)
  @ApiOperation({ summary: "Notify me requests, with what happened after the email" })
  async requests(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(wishlistRequestsQuerySchema)) query: WishlistRequestsQuery,
    @Req() req: Request,
  ): Promise<
    DetailResponse<WishlistRequestView[]> & { total: number; waiting: number; sent: number }
  > {
    const { data, ...counts } = await this.wishlist.requests(store.store_id, query);
    return { data, ...counts, request_id: String(req.id) };
  }

  @Get("requests.csv")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_READ, PERMISSIONS.WISHLIST_MANAGE)
  @ApiOperation({ summary: "Every Notify me request, as CSV" })
  async requestsCsv(@CurrentStore() store: StoreContext, @Res() res: Response) {
    const csv = await this.wishlist.requestsCsv(store.store_id);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="back-in-stock-requests_${day}.csv"`,
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.send(csv);
  }

  @Post("emails/preview")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Emails: preview one email's unsaved words with sample content" })
  @ApiZodBody(wishlistEmailDraftSchema)
  async previewEmail(
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(wishlistEmailDraftSchema)) body: WishlistEmailDraft,
    @Req() req: Request,
  ): Promise<DetailResponse<WishlistEmailPreview>> {
    const { kind, ...draft } = body;
    return {
      data: await this.emailEditor.preview(store.store_id, kind, draft),
      request_id: String(req.id),
    };
  }

  @Post("emails/test")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Emails: send the unsaved email, with sample content, to yourself" })
  @ApiZodBody(wishlistEmailDraftSchema)
  async testEmail(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(wishlistEmailDraftSchema)) body: WishlistEmailDraft,
    @Req() req: Request,
  ): Promise<DetailResponse<{ to: string }>> {
    const { kind, ...draft } = body;
    const actor = { store_id: store.store_id, user_id: auth.user_id, request_id: String(req.id) };
    return {
      data: await this.emailEditor.test(actor, kind, draft, auth.email),
      request_id: String(req.id),
    };
  }
}
