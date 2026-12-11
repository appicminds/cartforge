import { Controller, Get, Param, Query, Req, Res } from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  HEADERS,
  type DetailResponse,
  type StorefrontFeaturedReview,
  type StorefrontProductReviews,
} from "@cartforge/types";
import {
  handleSchema,
  storefrontFeaturedReviewsQuerySchema,
  storefrontReviewsQuerySchema,
  type StorefrontFeaturedReviewsQuery,
  type StorefrontReviewsQuery,
} from "@cartforge/validation";
import { Public } from "../auth/decorators";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { StorefrontService } from "../storefront/storefront.service";
import { ReviewsStorefrontService } from "./reviews-storefront.service";

/** Same caching as the catalog: the storefront's tagged cache is purged on review changes. */
const CACHE = "public, max-age=0, must-revalidate";

/** Reviews app on the storefront (public; 404 when the app isn't installed). */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront")
export class ReviewsStorefrontController {
  constructor(
    private readonly storefront: StorefrontService,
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
}
