import { STOREFRONT_STORES, type StorefrontStores } from "@cartforge/server-kit/host";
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
  Inject,
} from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  HEADERS,
  type DetailResponse,
  type StorefrontFeaturedReview,
  type StorefrontProductReviews,
  type StorefrontReviewVote,
  type StorefrontStoreReviews,
} from "@cartforge/types";
import {
  handleSchema,
  reviewReportSchema,
  storefrontFeaturedReviewsQuerySchema,
  storefrontReviewsQuerySchema,
  storefrontStoreReviewsQuerySchema,
  type ReviewReportInput,
  type StorefrontFeaturedReviewsQuery,
  type StorefrontReviewsQuery,
  type StorefrontStoreReviewsQuery,
} from "@cartforge/validation";
import { Public } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody } from "@cartforge/server-kit/openapi";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { ReviewsStorefrontService } from "./reviews-storefront.service";

/** Same caching as the catalog: the storefront's tagged cache is purged on review changes. */
const CACHE = "public, max-age=0, must-revalidate";
const NO_STORE = "no-store";
const uuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Review") });
const shopperIp = (req: Request) => req.get("x-shopper-ip")?.slice(0, 64) || req.ip || "";

/** Reviews app on the storefront (public; 404 when the app isn't installed). */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront")
export class ReviewsStorefrontController {
  constructor(
    @Inject(STOREFRONT_STORES) private readonly storefront: StorefrontStores,
    private readonly reviews: ReviewsStorefrontService,
  ) {}

  @Get("products/:handle/reviews")
  @ApiOperation({ summary: "A product's published reviews, star summary and rich-result data" })
  async forProduct(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("handle", new ZodValidationPipe(handleSchema)) handle: string,
    @Query(new ZodValidationPipe(storefrontReviewsQuerySchema)) q: StorefrontReviewsQuery,
  ): Promise<StorefrontProductReviews & { request_id: string }> {
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    res.setHeader("Cache-Control", CACHE);
    return { ...(await this.reviews.forProduct(store.id, handle, q)), request_id: String(req.id) };
  }

  @Get("reviews/featured")
  @ApiOperation({ summary: "Featured and recent 4★+ reviews for the home-page carousel" })
  async featured(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(storefrontFeaturedReviewsQuerySchema))
    q: StorefrontFeaturedReviewsQuery,
  ): Promise<DetailResponse<StorefrontFeaturedReview[]>> {
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    res.setHeader("Cache-Control", CACHE);
    return { data: await this.reviews.featured(store.id, q), request_id: String(req.id) };
  }

  @Get("reviews")
  @ApiOperation({
    summary: "The whole store's published reviews with a store-wide star summary",
  })
  async forStore(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(storefrontStoreReviewsQuerySchema)) q: StorefrontStoreReviewsQuery,
  ): Promise<StorefrontStoreReviews & { request_id: string }> {
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    res.setHeader("Cache-Control", CACHE);
    return { ...(await this.reviews.forStore(store.id, q)), request_id: String(req.id) };
  }

  @Post("reviews/:id/helpful")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "A shopper found a review helpful (once each)" })
  async helpful(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("id", uuid) id: string,
  ): Promise<DetailResponse<StorefrontReviewVote>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    return {
      data: await this.reviews.helpful(store.id, id, shopperIp(req)),
      request_id: String(req.id),
    };
  }

  @Post("reviews/:id/report")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(reviewReportSchema)
  @ApiOperation({ summary: "A shopper reports a review to the store (once each)" })
  async report(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(reviewReportSchema)) body: ReviewReportInput,
  ): Promise<DetailResponse<{ reported: true }>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.reviews.report(store.id, id, shopperIp(req), body.reason);
    return { data: { reported: true }, request_id: String(req.id) };
  }
}
