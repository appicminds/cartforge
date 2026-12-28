import {
  CUSTOMER_SESSIONS,
  MEDIA_UPLOADS,
  type CustomerSessions,
  type MediaUploads,
  type UploadedFile,
} from "@cartforge/server-kit/host";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { CATALOG_ERROR_CODES, ERROR_CODES } from "@cartforge/types";
import {
  REVIEW_VIDEO_MAX_BYTES,
  type ReviewsSettings,
  type ReviewVideoCompleteInput,
  type ReviewVideoStartInput,
} from "@cartforge/validation";
import { AppException } from "@cartforge/server-kit/errors";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import type { DirectUpload } from "@cartforge/server-kit/storage";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { RedisService } from "@cartforge/server-kit/redis";
import { reviewVideoUploadKey } from "./review-video-id";
import { ReviewRequestsService } from "./review-requests.service";

export interface ReviewVideoContext {
  customerToken?: string;
}

/**
 * Shoppers' review videos (docs/APPS.md §6.4): MP4, WebM or MOV, up to 60 seconds and
 * 100 MB, one per review. Uploaded first, the same two steps as product videos (straight
 * to storage where the driver can, else through the API), then named by `video_id` when
 * the review is sent. Allowed through a review-request link, or the product page's form
 * when the store has it on. Kept out of the store's library.
 */
@Injectable()
export class ReviewVideosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Inject(MEDIA_UPLOADS) private readonly media: MediaUploads,
    private readonly requests: ReviewRequestsService,
    private readonly extensions: ExtensionsService,
    @Inject(CUSTOMER_SESSIONS) private readonly accounts: CustomerSessions,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private get maxBytes() {
    return Math.min(REVIEW_VIDEO_MAX_BYTES, this.env.MEDIA_MAX_VIDEO_BYTES);
  }

  /** The shopper may add a video: a live review link, or the product page's form. */
  private async allow(
    storeId: string,
    by: { token?: string; product_handle?: string },
    ctx: ReviewVideoContext,
  ): Promise<void> {
    if (by.token) {
      await this.requests.assertLink(storeId, by.token);
      return;
    }
    await this.extensions.assertInstalled(storeId, "reviews");
    const s = (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings | null;
    if (!s || s.storefront_form === "off") throw AppException.notFound("Review form");
    const product = await this.prisma.product.findFirst({
      where: { store_id: storeId, handle: by.product_handle, status: "active", deleted_at: null },
      select: { id: true },
    });
    if (!product) throw AppException.notFound("Product");
    if (
      s.storefront_form === "customers" &&
      !(await this.accounts.resolve(storeId, ctx.customerToken))
    )
      throw new AppException(
        ERROR_CODES.UNAUTHENTICATED,
        "Sign in to write a review.",
        HttpStatus.UNAUTHORIZED,
      );
  }

  private tooLarge() {
    const mb = Math.floor(this.maxBytes / 1024 / 1024);
    return new AppException(
      CATALOG_ERROR_CODES.MEDIA_TOO_LARGE,
      `Videos can be up to ${mb} MB.`,
      HttpStatus.PAYLOAD_TOO_LARGE,
      [{ path: "video", message: `Videos can be up to ${mb} MB.`, code: "too_large" }],
    );
  }

  /** Step 1: where to send the file (null when this exact video is already stored). */
  async start(
    storeId: string,
    input: ReviewVideoStartInput,
    ctx: ReviewVideoContext,
  ): Promise<{ upload: DirectUpload | null }> {
    await this.allow(storeId, input, ctx);
    if (input.size_bytes > this.maxBytes) throw this.tooLarge();
    const { upload } = await this.media.startVideoUpload(
      {
        filename: input.filename,
        mime_type: input.mime_type,
        size_bytes: input.size_bytes,
        checksum_sha256: input.checksum_sha256,
      },
      { store_id: storeId, user_id: null },
    );
    return { upload };
  }

  /** Step 2: register the video with its cover frame; returns the id the review names. */
  async complete(
    storeId: string,
    input: ReviewVideoCompleteInput,
    poster: UploadedFile,
    file: UploadedFile | undefined,
    ctx: ReviewVideoContext,
  ): Promise<{ id: string; poster_url: string; duration_ms: number | null }> {
    await this.allow(storeId, input, ctx);
    if (file && file.buffer.length > this.maxBytes) throw this.tooLarge();
    const { token: _t, product_handle: _p, ...video } = input;
    const a = await this.media.completeVideo(
      { ...video, alt_text: null },
      poster,
      file,
      { store_id: storeId, user_id: null },
      "review",
    );
    if (a.size_bytes > this.maxBytes) throw this.tooLarge();
    await this.redis.set(reviewVideoUploadKey(storeId, a.id), "1", "EX", 86_400);
    return { id: a.id, poster_url: a.thumb_url ?? a.url, duration_ms: a.duration_ms };
  }
}
