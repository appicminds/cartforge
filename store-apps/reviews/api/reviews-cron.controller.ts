import { timingSafeEqual } from "node:crypto";
import { Controller, Get, Inject, Req } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { Public } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { ReviewNotificationsService } from "./review-notifications.service";
import { ReviewRequestsService, type ReviewCronResult } from "./review-requests.service";

/** Sends due review requests and reminders (Bearer `CRON_SECRET`; hourly or daily). */
@ApiTags("internal")
@Public()
@Controller("internal/cron")
export class ReviewsCronController {
  constructor(
    private readonly requests: ReviewRequestsService,
    private readonly notifications: ReviewNotificationsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Get("reviews")
  @ApiOperation({ summary: "Schedule and send review-request emails and reminders (cron)" })
  async run(@Req() req: Request): Promise<{ data: ReviewCronResult }> {
    const secret = this.env.CRON_SECRET;
    const given = Buffer.from(req.get("authorization") ?? "");
    const want = Buffer.from(`Bearer ${secret ?? ""}`);
    if (!secret || given.length !== want.length || !timingSafeEqual(given, want))
      throw AppException.notFound("Resource");
    const result = await this.requests.run();
    return { data: { ...result, summaries: await this.notifications.weekly() } };
  }
}
