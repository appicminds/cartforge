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
  Req,
  Res,
} from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  HEADERS,
  type DetailResponse,
  type StorefrontNotifyResult,
  type StorefrontSharedWishlist,
  type StorefrontWishlist,
  type StorefrontWishlistConfig,
} from "@cartforge/types";
import {
  storefrontNotifySchema,
  storefrontWishlistAddSchema,
  type StorefrontNotifyInput,
  type StorefrontWishlistAddInput,
} from "@cartforge/validation";
import { Public } from "../auth/decorators";
import { RateLimitService } from "../auth/rate-limit.service";
import { AppException } from "../common/app-exception";
import { ApiZodBody } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { StorefrontService } from "../storefront/storefront.service";
import { WishlistStorefrontService, type WishlistShopper } from "./wishlist-storefront.service";

const NO_STORE = "no-store";
const productUuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Product") });
/** Storefront servers share an IP; they forward the shopper's. */
const shopperIp = (req: Request) => req.get("x-shopper-ip")?.slice(0, 64) || req.ip || "";
const marketParam = (req: Request) =>
  typeof req.query.market === "string" ? req.query.market.slice(0, 40) : undefined;
const shopper = (req: Request): WishlistShopper => ({
  customerToken: req.get("x-customer-token") || undefined,
  guestKey: req.get("x-wishlist-key") || undefined,
});

/**
 * The Wishlist app on the storefront (public; 404 while the app isn't installed).
 * Each answer is one shopper's own list, so nothing is shared-cached.
 */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@ApiHeader({ name: "X-Wishlist-Key", required: false, description: "A guest browser's random key" })
@Public()
@Controller("storefront/wishlist")
export class WishlistStorefrontController {
  constructor(
    private readonly storefront: StorefrontService,
    private readonly wishlist: WishlistStorefrontService,
    private readonly limits: RateLimitService,
  ) {}

  @Get("config")
  @ApiOperation({ summary: "Where the theme draws hearts, and what Notify me asks" })
  async config(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DetailResponse<StorefrontWishlistConfig>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    return { data: await this.wishlist.config(store.id), request_id: String(req.id) };
  }

  @Get()
  @ApiOperation({ summary: "The shopper's wishlist, with today's prices and labels" })
  async get(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DetailResponse<StorefrontWishlist>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`wishlist-read:${store.id}:${shopperIp(req)}`, 300, 3600);
    const market = await this.storefront.market(store.id, marketParam(req));
    return {
      data: await this.wishlist.get(store.id, market, shopper(req)),
      request_id: String(req.id),
    };
  }

  @Post("items")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(storefrontWishlistAddSchema)
  @ApiOperation({ summary: "Save a product (the heart)" })
  async add(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(storefrontWishlistAddSchema)) body: StorefrontWishlistAddInput,
  ): Promise<DetailResponse<StorefrontWishlist>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`wishlist-write:${store.id}:${shopperIp(req)}`, 120, 3600);
    const market = await this.storefront.market(store.id, marketParam(req));
    return {
      data: await this.wishlist.add(store.id, market, shopper(req), body),
      request_id: String(req.id),
    };
  }

  @Delete("items/:productId")
  @ApiOperation({ summary: "Remove a saved product" })
  async remove(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("productId", productUuid) productId: string,
  ): Promise<DetailResponse<StorefrontWishlist>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`wishlist-write:${store.id}:${shopperIp(req)}`, 120, 3600);
    const market = await this.storefront.market(store.id, marketParam(req));
    return {
      data: await this.wishlist.remove(store.id, market, shopper(req), productId),
      request_id: String(req.id),
    };
  }

  @Post("merge")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "After sign-in: the guest browser's list joins the account's" })
  async merge(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DetailResponse<StorefrontWishlist>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`wishlist-write:${store.id}:${shopperIp(req)}`, 120, 3600);
    const market = await this.storefront.market(store.id, marketParam(req));
    return {
      data: await this.wishlist.merge(store.id, market, shopper(req)),
      request_id: String(req.id),
    };
  }

  @Post("share")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "A read-only link to the list" })
  async share(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DetailResponse<{ share_token: string }>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`wishlist-write:${store.id}:${shopperIp(req)}`, 120, 3600);
    return { data: await this.wishlist.share(store.id, shopper(req)), request_id: String(req.id) };
  }

  @Get("shared/:token")
  @ApiOperation({ summary: "A shared list: products only, never who made it" })
  async shared(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("token") token: string,
  ): Promise<DetailResponse<StorefrontSharedWishlist>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`wishlist-shared:${store.id}:${shopperIp(req)}`, 120, 3600);
    if (!/^[A-Za-z0-9_-]{16,32}$/.test(token)) throw AppException.notFound("Wishlist");
    const market = await this.storefront.market(store.id, marketParam(req));
    return {
      data: await this.wishlist.shared(store.id, market, token),
      request_id: String(req.id),
    };
  }

  @Post("notify")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(storefrontNotifySchema)
  @ApiOperation({
    summary: "Notify me on a sold-out size: one tap when signed in, an email for guests",
  })
  async notify(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(storefrontNotifySchema)) body: StorefrontNotifyInput,
  ): Promise<DetailResponse<StorefrontNotifyResult>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`wishlist-notify:${store.id}:${shopperIp(req)}`, 20, 3600);
    const market = await this.storefront.market(store.id, marketParam(req));
    return {
      data: await this.wishlist.notify(store.id, market, shopper(req), body),
      request_id: String(req.id),
    };
  }
}
