import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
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
  type StorefrontSignupForms,
  type StorefrontSignupResult,
} from "@cartforge/types";
import {
  storefrontSignupConfirmSchema,
  storefrontSignupEventSchema,
  storefrontSignupSchema,
  type StorefrontSignupConfirmInput,
  type StorefrontSignupEventInput,
  type StorefrontSignupInput,
} from "@cartforge/validation";
import { Public } from "@cartforge/server-kit/auth";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody } from "@cartforge/server-kit/openapi";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { STOREFRONT_STORES, type StorefrontStores } from "@cartforge/server-kit/host";
import { PopupsStorefrontService } from "./popups-storefront.service";

const NO_STORE = "no-store";
const uuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Form") });
/** Storefront servers share an IP; they forward the shopper's. */
const shopperIp = (req: Request) => req.get("x-shopper-ip")?.slice(0, 64) || req.ip || "";
const country = (req: Request) => {
  const c = req.get("x-shopper-country")?.trim().toUpperCase();
  return c && /^[A-Z]{2}$/.test(c) ? c : undefined;
};

/** Popups on the storefront (public; 404 while the app isn't installed). */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront/popups")
export class PopupsStorefrontController {
  constructor(
    @Inject(STOREFRONT_STORES) private readonly storefront: StorefrontStores,
    private readonly popups: PopupsStorefrontService,
    private readonly limits: RateLimitService,
  ) {}

  @Get("forms")
  @ApiOperation({ summary: "The signup forms that are on, and when to show them" })
  async forms(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DetailResponse<StorefrontSignupForms>> {
    // Per shopper (signed-in subscribers see none), so never shared-cached.
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    return {
      data: await this.popups.forms(store.id, req.get("x-customer-token") ?? undefined),
      request_id: String(req.id),
    };
  }

  @Post("forms/:id/events")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(storefrontSignupEventSchema)
  @ApiOperation({ summary: "A form was seen or closed (counted once a day per shopper)" })
  async event(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(storefrontSignupEventSchema)) body: StorefrontSignupEventInput,
  ): Promise<DetailResponse<{ counted: boolean }>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`popups-event:${store.id}:${shopperIp(req)}`, 120, 3600);
    return {
      data: await this.popups.event(store.id, id, body, shopperIp(req)),
      request_id: String(req.id),
    };
  }

  @Post("forms/:id/signup")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(storefrontSignupSchema)
  @ApiOperation({
    summary: "A shopper signs up: consent recorded, code given or confirm email sent",
  })
  async signup(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(storefrontSignupSchema)) body: StorefrontSignupInput,
  ): Promise<DetailResponse<StorefrontSignupResult>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    const ip = shopperIp(req);
    await this.limits.hit(`popups-signup:${store.id}:${ip}`, 10, 3600);
    return {
      data: await this.popups.signup(store.id, id, body, {
        ip,
        country: country(req),
        customerToken: req.get("x-customer-token") ?? undefined,
      }),
      request_id: String(req.id),
    };
  }

  @Post("confirm")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(storefrontSignupConfirmSchema)
  @ApiOperation({ summary: "The link in the confirm email: subscribes and shows the code" })
  async confirm(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(storefrontSignupConfirmSchema)) body: StorefrontSignupConfirmInput,
  ): Promise<DetailResponse<StorefrontSignupResult>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`popups-confirm:${store.id}:${shopperIp(req)}`, 20, 3600);
    return { data: await this.popups.confirm(store.id, body.token), request_id: String(req.id) };
  }
}
