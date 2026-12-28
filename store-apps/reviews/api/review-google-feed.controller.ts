import { STOREFRONT_STORES, type StorefrontStores } from "@cartforge/server-kit/host";
import { Controller, Get, Header, Req, Res, Inject } from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  HEADERS,
  PERMISSIONS,
  type DetailResponse,
  type ReviewGoogleFeedView,
} from "@cartforge/types";
import { CurrentStore, Public, RequirePermissions } from "@cartforge/server-kit/auth";
import type { StoreContext } from "@cartforge/server-kit/request-context";
import { RequiresApp } from "@cartforge/server-kit/requires-app";
import { ReviewGoogleFeedService } from "./review-google-feed.service";

/** Settings → Collecting → Google Shopping: the feed's address and what's in it. */
@ApiTags("reviews")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@RequiresApp("reviews")
@Controller("reviews/google-feed")
export class ReviewGoogleFeedController {
  constructor(private readonly feed: ReviewGoogleFeedService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.APPS_MANAGE)
  @ApiOperation({ summary: "The Google Shopping reviews feed: address, review count, last change" })
  async view(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<DetailResponse<ReviewGoogleFeedView>> {
    return { data: await this.feed.view(store.store_id), request_id: String(req.id) };
  }
}

/** The public feed Merchant Center reads (served by the storefront at /reviews/google-shopping.xml). */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront/reviews")
export class ReviewGoogleFeedStorefrontController {
  constructor(
    @Inject(STOREFRONT_STORES) private readonly storefront: StorefrontStores,
    private readonly feed: ReviewGoogleFeedService,
  ) {}

  @Get("google-feed.xml")
  @Header("Content-Type", "application/xml; charset=utf-8")
  @ApiOperation({ summary: "Google Shopping product reviews feed (XML, schema 2.3)" })
  async xml(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<string> {
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Robots-Tag", "noindex");
    return this.feed.xml(store.id);
  }
}
