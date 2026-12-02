import { z } from "zod";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { emailSchema } from "@cartforge/checkout-engine";
import { HEADERS, type DetailResponse, type StorefrontProductExtras } from "@cartforge/types";
import { Public } from "../auth/decorators";
import { RateLimitService } from "../auth/rate-limit.service";
import { AppException } from "../common/app-exception";
import { ApiZodBody } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { StockAlertsService } from "../inventory/stock-alerts.service";
import { StorefrontService } from "../storefront/storefront.service";
import { ProductExtrasService } from "./product-extras.service";

const CACHE = "public, max-age=60, stale-while-revalidate=300";
const stockAlertSchema = z.object({ variant_id: z.string().uuid(), email: emailSchema }).strict();
type StockAlertBody = z.output<typeof stockAlertSchema>;

/** Product page extras: delivery estimate, offers and "Notify me when it's back". */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront")
export class ProductExtrasController {
  constructor(
    private readonly storefront: StorefrontService,
    private readonly extras: ProductExtrasService,
    private readonly alerts: StockAlertsService,
    private readonly limits: RateLimitService,
  ) {}

  @Get("products/:id/extras")
  @ApiOperation({ summary: "Delivery estimate and live automatic offers for a product page" })
  @ApiQuery({ name: "market", required: false })
  async productExtras(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("id", new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Product") }))
    id: string,
    @Query("market") market: unknown,
  ): Promise<DetailResponse<StorefrontProductExtras>> {
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    res.setHeader("Cache-Control", CACHE);
    const m = await this.storefront.market(
      store.id,
      typeof market === "string" ? market.slice(0, 40) : undefined,
    );
    return { data: await this.extras.extras(store.id, m, id), request_id: String(req.id) };
  }

  @Post("stock-alerts")
  @HttpCode(201)
  @ApiZodBody(stockAlertSchema)
  @ApiOperation({ summary: "Ask to be emailed when a sold-out variant is back in stock" })
  async stockAlert(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(stockAlertSchema)) body: StockAlertBody,
  ): Promise<DetailResponse<{ saved: true }>> {
    res.setHeader("Cache-Control", "private, no-store");
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    const ip = req.get("x-shopper-ip")?.slice(0, 64) || req.ip;
    await this.limits.hit(`stock-alert:${store.id}:${ip}`, 10, 600);
    if (!(await this.alerts.request(store.id, body.variant_id, body.email)))
      throw AppException.notFound("Product");
    return { data: { saved: true }, request_id: String(req.id) };
  }
}
