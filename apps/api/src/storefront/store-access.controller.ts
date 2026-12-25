import { Body, Controller, HttpCode, Post, Req, Res } from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { z } from "zod";
import { HEADERS, type DetailResponse } from "@cartforge/types";
import { storefrontAccessSchema, storefrontSubscribeSchema } from "@cartforge/validation";
import { Public } from "../auth/decorators";
import { RateLimitService } from "../auth/rate-limit.service";
import { ApiZodBody } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { StoreAccessService } from "./store-access.service";
import { StorefrontService } from "./storefront.service";

const NO_STORE = "private, no-store";
const checkSchema = z.object({ token: z.string().min(10).max(800) }).strict();

/** Storefront servers share an IP; they forward the shopper's for fair limits. */
const shopperIp = (req: Request) => req.get("x-shopper-ip")?.slice(0, 64) || req.ip;

/** Coming-soon mode, shopper side: the password form, pass checks and "Notify me". */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront")
export class StoreAccessController {
  constructor(
    private readonly storefront: StorefrontService,
    private readonly access: StoreAccessService,
    private readonly limits: RateLimitService,
  ) {}

  @Post("access")
  @HttpCode(200)
  @ApiZodBody(storefrontAccessSchema)
  @ApiOperation({ summary: "Coming-soon password: returns a pass for the storefront's cookie" })
  async unlock(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(storefrontAccessSchema)) body: { password: string },
  ): Promise<DetailResponse<{ token: string; expires_at: string }>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`store-access:${store.id}:${shopperIp(req)}`, 10, 600);
    const pass = await this.access.unlock(store.id, body.password);
    return {
      data: { token: pass.token, expires_at: pass.expires.toISOString() },
      request_id: String(req.id),
    };
  }

  @Post("access/check")
  @HttpCode(200)
  @ApiZodBody(checkSchema)
  @ApiOperation({ summary: "Whether a pass (or theme preview token) may see a closed store" })
  async check(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(checkSchema)) body: { token: string },
  ): Promise<DetailResponse<{ allowed: boolean }>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    return {
      data: { allowed: await this.access.allowed(store.id, body.token) },
      request_id: String(req.id),
    };
  }

  @Post("subscribe")
  @HttpCode(204)
  @ApiZodBody(storefrontSubscribeSchema)
  @ApiOperation({
    summary:
      'Coming-soon "Notify me" or the theme popup: add the email to the store\'s marketing subscribers',
  })
  async subscribe(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(storefrontSubscribeSchema))
    body: { email: string; source: "coming-soon" | "popup" },
  ): Promise<void> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`subscribe:${store.id}:${shopperIp(req)}`, 20, 600);
    await this.access.subscribe(store.id, body.email, body.source);
  }
}
