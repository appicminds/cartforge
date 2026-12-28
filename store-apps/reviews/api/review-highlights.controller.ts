import { STOREFRONT_STORES, type StorefrontStores } from "@cartforge/server-kit/host";
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  Inject,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  HEADERS,
  PERMISSIONS,
  type DetailResponse,
  type ReviewView,
  type StorefrontReviewHighlight,
} from "@cartforge/types";
import {
  handleSchema,
  reviewHighlightCreateSchema,
  storefrontHighlightsQuerySchema,
  type ReviewHighlightCreateInput,
  type StorefrontHighlightsQuery,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, Public, RequirePermissions } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody } from "@cartforge/server-kit/openapi";
import type { AuthContext, StoreContext } from "@cartforge/server-kit/request-context";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { RequiresApp } from "@cartforge/server-kit/requires-app";
import { InvalidatesStorefront } from "@cartforge/server-kit/revalidation";
import { ReviewHighlightsService } from "./review-highlights.service";

const reviewId = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Review") });
const highlightId = new ParseUUIDPipe({
  exceptionFactory: () => AppException.notFound("Highlight"),
});

/** Apps → Reviews → a review → Add highlight (docs/APPS.md §6.13). */
@ApiTags("reviews")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@RequiresApp("reviews")
@InvalidatesStorefront()
@Controller("reviews/:id/highlights")
export class ReviewHighlightsController {
  constructor(private readonly highlights: ReviewHighlightsService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiZodBody(reviewHighlightCreateSchema)
  @ApiOperation({ summary: "Add a highlight: words from the review's own text" })
  async add(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", reviewId) id: string,
    @Body(new ZodValidationPipe(reviewHighlightCreateSchema)) body: ReviewHighlightCreateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewView>> {
    return {
      data: await this.highlights.add(id, body, {
        store_id: store.store_id,
        user_id: auth.user_id,
        request_id: String(req.id),
      }),
      request_id: String(req.id),
    };
  }

  @Delete(":highlightId")
  @RequirePermissions(PERMISSIONS.REVIEWS_MODERATE)
  @ApiOperation({ summary: "Remove a highlight" })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", reviewId) id: string,
    @Param("highlightId", highlightId) hid: string,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewView>> {
    return {
      data: await this.highlights.remove(id, hid, {
        store_id: store.store_id,
        user_id: auth.user_id,
        request_id: String(req.id),
      }),
      request_id: String(req.id),
    };
  }
}

/** The Review highlights block's data (public; 404 when the app isn't installed). */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront")
export class ReviewHighlightsStorefrontController {
  constructor(
    @Inject(STOREFRONT_STORES) private readonly storefront: StorefrontStores,
    private readonly highlights: ReviewHighlightsService,
  ) {}

  @Get("products/:handle/highlights")
  @ApiOperation({ summary: "A product's review highlights, newest first" })
  async forProduct(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("handle", new ZodValidationPipe(handleSchema)) handle: string,
    @Query(new ZodValidationPipe(storefrontHighlightsQuerySchema)) q: StorefrontHighlightsQuery,
  ): Promise<{ data: StorefrontReviewHighlight[]; request_id: string }> {
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    return {
      data: await this.highlights.forProduct(store.id, handle, q),
      request_id: String(req.id),
    };
  }
}
