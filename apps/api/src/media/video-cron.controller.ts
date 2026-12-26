import { timingSafeEqual } from "node:crypto";
import { Controller, Get, Inject, Req } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { Public } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import { API_ENV, type ApiEnv } from "../config/env";
import { VideoCompressorService } from "./video-compressor.service";

/** Starts background video compression (the scheduler calls it every 5 minutes). */
@ApiTags("internal")
@Public()
@Controller("internal/cron")
export class VideoCronController {
  constructor(
    private readonly videos: VideoCompressorService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Get("videos")
  @ApiOperation({ summary: "Compress uploaded videos in the background (cron)" })
  run(@Req() req: Request): { data: { started: boolean } } {
    const secret = this.env.CRON_SECRET;
    const given = Buffer.from(req.get("authorization") ?? "");
    const want = Buffer.from(`Bearer ${secret ?? ""}`);
    if (!secret || given.length !== want.length || !timingSafeEqual(given, want))
      throw AppException.notFound("Resource");
    return { data: { started: this.videos.start() } };
  }
}
