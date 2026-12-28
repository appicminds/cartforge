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
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  PERMISSIONS,
  type DetailResponse,
  type ListResponse,
  type OrderReviewRequest,
  type ReviewExcludedProduct,
  type ReviewRequestUsage,
  type ReviewBulkResult,
  type ReviewsDashboard,
  type ReviewStats,
  type ReviewView,
  REVIEW_EMAIL_KEYS,
  type ReviewEmailKey,
  type ReviewEmailPreview,
  type ReviewEmailView,
  type ReviewWidgetsView,
  type ReviewAttributeView,
} from "@cartforge/types";
import { REVIEW_WIDGETS, type ReviewWidget } from "@cartforge/theme-engine";
import {
  reviewBulkSchema,
  reviewCreateSchema,
  reviewListQuerySchema,
  reviewPastOrdersSchema,
  reviewPrivateReplySchema,
  type ReviewPrivateReplyInput,
  reviewRequestSendSchema,
  type ReviewPastOrdersInput,
  type ReviewRequestSendInput,
  reviewsDashboardQuerySchema,
  type ReviewsDashboardQuery,
  reviewUpdateSchema,
  uuidSchema,
  type ReviewBulkInput,
  type ReviewCreateInput,
  type ReviewListQuery,
  type ReviewUpdateInput,
  reviewEmailDraftSchema,
  type ReviewEmailOverride,
  reviewAttributeCreateSchema,
  reviewAttributeOrderSchema,
  reviewAttributeUpdateSchema,
  type ReviewAttributeCreateInput,
  type ReviewAttributeOrderInput,
  type ReviewAttributeUpdateInput,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, RequirePermissions } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody } from "@cartforge/server-kit/openapi";
import type { AuthContext, StoreContext } from "@cartforge/server-kit/request-context";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { RequiresApp } from "@cartforge/server-kit/requires-app";
import { InvalidatesStorefront } from "@cartforge/server-kit/revalidation";
import type { ReviewActor } from "./reviews.service";
import { ReviewsService } from "./reviews.service";
import { ReviewsDashboardService } from "./reviews-dashboard.service";
import { ReviewPrivateReplyService } from "./review-private-reply.service";
import { ReviewEmailEditorService } from "./review-email-editor.service";
import { ReviewRequestsService } from "./review-requests.service";
import { ReviewWidgetsService } from "./review-widgets.service";
import { ReviewAttributesService } from "./review-attributes.service";

const uuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Review") });
const orderUuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Order") });
const requestUuid = new ParseUUIDPipe({
  exceptionFactory: () => AppException.notFound("Review request"),
});
const emailKey = (key: string): ReviewEmailKey => {
  if (!(REVIEW_EMAIL_KEYS as readonly string[]).includes(key)) throw AppException.notFound("Email");
  return key as ReviewEmailKey;
};

const attributeUuid = new ParseUUIDPipe({
  exceptionFactory: () => AppException.notFound("Question"),
});

const widgetKey = (key: string): ReviewWidget => {
  if (!(REVIEW_WIDGETS as readonly string[]).includes(key)) throw AppException.notFound("Widget");
  return key as ReviewWidget;
};

const actor = (auth: AuthContext, store: StoreContext, req: Request): ReviewActor => ({
  store_id: store.store_id,
  user_id: auth.user_id,
  request_id: String(req.id),
});

/** Apps → Reviews (docs/APPS.md §3.3). Only while the store has the app installed. */
@ApiTags("reviews")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@RequiresApp("reviews")
@InvalidatesStorefront()
@Controller("reviews")
export class ReviewsController {
  constructor(
    private readonly reviews: ReviewsService,
    private readonly dashboard: ReviewsDashboardService,
    private readonly requests: ReviewRequestsService,
    private readonly privateReply: ReviewPrivateReplyService,
    private readonly emailEditor: ReviewEmailEditorService,
    private readonly widgets: ReviewWidgetsService,
    private readonly attributes: ReviewAttributesService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Reviews, by tab (status), filters, search and sort" })
  async list(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(reviewListQuerySchema)) query: ReviewListQuery,
    @Req() req: Request,
  ): Promise<ListResponse<ReviewView>> {
    return { ...(await this.reviews.list(store.store_id, query)), request_id: String(req.id) };
  }

  @Get("dashboard")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({
    summary: "Dashboard: requests and reviews in a period, rating, getting-started checklist",
  })
  async dashboardView(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(reviewsDashboardQuerySchema)) query: ReviewsDashboardQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewsDashboard>> {
    return {
      data: await this.dashboard.get(store.store_id, query),
      request_id: String(req.id),
    };
  }

  @Get("stats")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Average, stars breakdown and how many reviews are in each tab" })
  async stats(
    @CurrentStore() store: StoreContext,
    @Query("product_id") productId: string | undefined,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewStats>> {
    if (productId !== undefined && !uuidSchema.safeParse(productId).success)
      throw AppException.validation([{ path: "product_id", message: "Invalid product" }]);
    return {
      data: await this.reviews.stats(store.store_id, productId),
      request_id: String(req.id),
    };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Add a review by hand (not verified)" })
  @ApiZodBody(reviewCreateSchema)
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(reviewCreateSchema)) body: ReviewCreateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewView>> {
    return {
      data: await this.reviews.create(body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post("bulk")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Publish, hide, mark as spam, feature or delete many reviews" })
  @ApiZodBody(reviewBulkSchema)
  async bulk(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(reviewBulkSchema)) body: ReviewBulkInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewBulkResult>> {
    return {
      data: await this.reviews.bulk(body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get("export.csv")
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({
    summary: "All reviews as CSV, with reviewers' emails (the import reads it back)",
  })
  async export(@CurrentStore() store: StoreContext, @Res() res: Response) {
    const csv = await this.reviews.exportCsv(store.store_id);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="reviews_export_${day}.csv"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(csv);
  }

  @Get("usage")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "This month's review requests against the plan's allowance" })
  async usage(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewRequestUsage>> {
    return { data: await this.requests.usage(store.store_id), request_id: String(req.id) };
  }

  @Get("requests/excluded-products")
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Products that never get an automatic review request" })
  async excludedProducts(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewExcludedProduct[]>> {
    return {
      data: await this.requests.excludedProducts(store.store_id),
      request_id: String(req.id),
    };
  }

  @Get("emails")
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Settings → Emails: each email's words and blocks" })
  async emails(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewEmailView[]>> {
    return { data: await this.emailEditor.list(store.store_id), request_id: String(req.id) };
  }

  @Post("emails/:key/preview")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Preview an email's unsaved words with sample content" })
  @ApiZodBody(reviewEmailDraftSchema)
  async previewEmail(
    @CurrentStore() store: StoreContext,
    @Param("key") key: string,
    @Body(new ZodValidationPipe(reviewEmailDraftSchema)) body: ReviewEmailOverride,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewEmailPreview>> {
    return {
      data: await this.emailEditor.preview(store.store_id, emailKey(key), body),
      request_id: String(req.id),
    };
  }

  @Post("emails/:key/test")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Send the unsaved email, with sample content, to yourself" })
  @ApiZodBody(reviewEmailDraftSchema)
  async testEmail(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("key") key: string,
    @Body(new ZodValidationPipe(reviewEmailDraftSchema)) body: ReviewEmailOverride,
    @Req() req: Request,
  ): Promise<DetailResponse<{ to: string }>> {
    return {
      data: await this.emailEditor.test(store.store_id, emailKey(key), body, auth.email),
      request_id: String(req.id),
    };
  }

  @Get("widgets")
  @RequirePermissions(PERMISSIONS.THEMES_WRITE)
  @ApiOperation({ summary: "Settings → Look → Widgets: which widgets the live theme has" })
  async widgetList(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewWidgetsView>> {
    return { data: await this.widgets.view(store.store_id), request_id: String(req.id) };
  }

  @Post("widgets/:key")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.THEMES_WRITE)
  @ApiOperation({
    summary:
      "Add to theme: put a widget in its place in the live theme (All reviews also makes its page)",
  })
  async addWidget(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("key") key: string,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewWidgetsView>> {
    return {
      data: await this.widgets.add(store.store_id, widgetKey(key), actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get("attributes")
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Settings → Collecting → Extra questions on the review form" })
  async attributeList(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<ListResponse<ReviewAttributeView>> {
    const data = await this.attributes.list(store.store_id);
    return {
      data,
      meta: { page: 1, page_size: data.length, total: data.length, total_pages: 1 },
      request_id: String(req.id),
    };
  }

  @Post("attributes")
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiZodBody(reviewAttributeCreateSchema)
  @ApiOperation({ summary: "Add an extra question (up to 10; one Would you recommend it?)" })
  async attributeCreate(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(reviewAttributeCreateSchema)) body: ReviewAttributeCreateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewAttributeView[]>> {
    return {
      data: await this.attributes.create(body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post("attributes/order")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiZodBody(reviewAttributeOrderSchema)
  @ApiOperation({ summary: "Put the extra questions in a new order" })
  async attributeOrder(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(reviewAttributeOrderSchema)) body: ReviewAttributeOrderInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewAttributeView[]>> {
    return {
      data: await this.attributes.reorder(body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Patch("attributes/:id")
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiZodBody(reviewAttributeUpdateSchema)
  @ApiOperation({ summary: "Change an extra question (its kind stays)" })
  async attributeUpdate(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", attributeUuid) id: string,
    @Body(new ZodValidationPipe(reviewAttributeUpdateSchema)) body: ReviewAttributeUpdateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewAttributeView[]>> {
    return {
      data: await this.attributes.update(id, body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete("attributes/:id")
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "Delete an extra question and its answers" })
  async attributeRemove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", attributeUuid) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewAttributeView[]>> {
    return {
      data: await this.attributes.remove(id, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get("requests/order/:orderId")
  @RequirePermissions(PERMISSIONS.ORDERS_READ)
  @ApiOperation({ summary: "An order's review request, for the card on the order page" })
  async orderRequest(
    @CurrentStore() store: StoreContext,
    @Param("orderId", orderUuid) orderId: string,
    @Req() req: Request,
  ): Promise<DetailResponse<OrderReviewRequest>> {
    return {
      data: await this.requests.forOrder(store.store_id, orderId),
      request_id: String(req.id),
    };
  }

  @Post("requests")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({
    summary: "Send an order's review request now (counts against the monthly allowance)",
  })
  @ApiZodBody(reviewRequestSendSchema)
  async sendRequest(
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(reviewRequestSendSchema)) body: ReviewRequestSendInput,
    @Req() req: Request,
  ): Promise<DetailResponse<OrderReviewRequest>> {
    return {
      data: await this.requests.sendNow(store.store_id, body),
      request_id: String(req.id),
    };
  }

  @Post("requests/past-orders")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({
    summary: "Ask past customers for reviews (once): orders shipped in the last 30–90 days",
  })
  @ApiZodBody(reviewPastOrdersSchema)
  async pastOrders(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(reviewPastOrdersSchema)) body: ReviewPastOrdersInput,
    @Req() req: Request,
  ): Promise<DetailResponse<{ scheduled: number }>> {
    return {
      data: await this.requests.askPastOrders(body.days, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post("requests/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Cancel a review request not sent yet, or its reminder" })
  async cancelRequest(
    @CurrentStore() store: StoreContext,
    @Param("id", requestUuid) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<OrderReviewRequest>> {
    return {
      data: await this.requests.cancel(store.store_id, id),
      request_id: String(req.id),
    };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "One review" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewView>> {
    return { data: await this.reviews.get(store.store_id, id), request_id: String(req.id) };
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Publish, hide, feature or reply to a review" })
  @ApiZodBody(reviewUpdateSchema)
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(reviewUpdateSchema)) body: ReviewUpdateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewView>> {
    return {
      data: await this.reviews.update(id, body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post(":id/private-reply")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Email the reviewer privately (not shown on the site)" })
  @ApiZodBody(reviewPrivateReplySchema)
  async reply(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(reviewPrivateReplySchema)) body: ReviewPrivateReplyInput,
    @Req() req: Request,
  ): Promise<DetailResponse<{ sent_at: string }>> {
    return {
      data: await this.privateReply.send(id, body.message, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Delete a review" })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.reviews.remove(id, actor(auth, store, req));
  }
}
