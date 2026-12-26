import { Inject, Injectable } from "@nestjs/common";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { readEmailTrackToken } from "./review-email-tracking";
import { reviewRequestToken } from "./review-token";

/**
 * Opens and clicks of review request emails (docs/APPS.md §6.2). An open is kept once per
 * email; every click is kept (a click also counts as an open, as many inboxes block images).
 */
@Injectable()
export class ReviewEmailEventsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  /** Records the event; for a click, returns the review page to send the shopper to. */
  async record(
    storeId: string,
    token: string,
    kind: "open" | "click",
  ): Promise<{ path: string | null }> {
    const t = readEmailTrackToken(this.env.SESSION_SECRET, token);
    if (!t) return { path: null };
    const request = await this.prisma.reviewRequest.findFirst({
      where: { id: t.requestId, store_id: storeId },
      select: { id: true },
    });
    if (!request) return { path: null };
    const opened = await this.prisma.reviewEmailEvent.findFirst({
      where: { request_id: request.id, email: t.email, kind: "opened" },
      select: { id: true },
    });
    const rows = [
      ...(opened ? [] : [{ kind: "opened" }]),
      ...(kind === "click" ? [{ kind: "clicked" }] : []),
    ].map((r) => ({ ...r, store_id: storeId, request_id: request.id, email: t.email }));
    if (rows.length) await this.prisma.reviewEmailEvent.createMany({ data: rows });
    return {
      path:
        kind === "click"
          ? `/reviews/write/${reviewRequestToken(this.env.SESSION_SECRET, request.id)}`
          : null,
    };
  }
}
