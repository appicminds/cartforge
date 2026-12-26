import { timingSafeEqual } from "node:crypto";
import { Controller, Get, Inject, Req } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { Public } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { WishlistEmailsService, type WishlistCronResult } from "./wishlist-emails.service";

/** Sends due price-drop, low-stock and reminder emails (Bearer `CRON_SECRET`; hourly or daily). */
@ApiTags("internal")
@Public()
@Controller("internal/cron")
export class WishlistCronController {
  constructor(
    private readonly emails: WishlistEmailsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Get("wishlist")
  @ApiOperation({ summary: "Send due Wishlist emails: price drop, low stock, reminder (cron)" })
  async run(@Req() req: Request): Promise<{ data: WishlistCronResult }> {
    const secret = this.env.CRON_SECRET;
    const given = Buffer.from(req.get("authorization") ?? "");
    const want = Buffer.from(`Bearer ${secret ?? ""}`);
    if (!secret || given.length !== want.length || !timingSafeEqual(given, want))
      throw AppException.notFound("Resource");
    return { data: await this.emails.run() };
  }
}
