import { timingSafeEqual } from "node:crypto";
import {
  type CallHandler,
  Controller,
  type ExecutionContext,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  type NestInterceptor,
  Param,
  Body,
  Post,
  Req,
  Res,
  UseInterceptors,
} from "@nestjs/common";
import { ApiConsumes, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import multer from "multer";
import type { Observable } from "rxjs";
import {
  CATALOG_ERROR_CODES,
  ERROR_CODES,
  HEADERS,
  REVIEW_MAX_PHOTOS,
  REVIEW_PHOTO_MAX_BYTES,
  type DetailResponse,
  type ReviewRequestSubmitResult,
  type ReviewRequestView,
  type StorefrontReviewSubmitResult,
} from "@cartforge/types";
import {
  handleSchema,
  reviewVideoCompleteSchema,
  reviewVideoStartSchema,
  reviewEmailEventSchema,
  type ReviewEmailEventInput,
  type ReviewVideoCompleteInput,
  type ReviewVideoStartInput,
  reviewRequestSubmitSchema,
  storefrontReviewSubmitSchema,
  type ReviewRequestSubmitInput,
  type StorefrontReviewSubmitInput,
} from "@cartforge/validation";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { Public } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody, ApiZodMultipartBody } from "@cartforge/server-kit/openapi";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { StorefrontService } from "../storefront/storefront.service";
import { InvalidatesStorefront } from "../storefront/revalidation";
import { VideoCompleteInterceptor } from "../media/upload.interceptor";
import type { DirectUpload } from "@cartforge/server-kit/storage";
import { ReviewFormService } from "./review-form.service";
import { ReviewVideosService } from "./review-videos.service";
import { ReviewEmailEventsService } from "./review-email-events.service";
import { ReviewNotificationsService } from "./review-notifications.service";
import { ReviewRequestsService, type ReviewCronResult } from "./review-requests.service";

const NO_STORE = "private, no-store";
const TOKEN = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/;

function tokenParam(token: string): string {
  if (!TOKEN.test(token)) throw AppException.notFound("Review request");
  return token;
}

const PHOTOS_BODY = {
  field: "photos",
  max: REVIEW_MAX_PHOTOS,
  description: "Up to 5 images (JPEG, PNG, WebP), each up to 5 MB",
};

/**
 * The write-a-review form: text fields plus up to 5 images in "photos", each up to
 * 5 MB. Images are checked and resized by the media pipeline afterwards.
 */
@Injectable()
export class ReviewPhotosInterceptor implements NestInterceptor {
  private readonly upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: REVIEW_PHOTO_MAX_BYTES,
      files: REVIEW_MAX_PHOTOS,
      fields: 12,
      fieldSize: 8192,
      parts: REVIEW_MAX_PHOTOS + 12,
    },
    fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith("image/")),
  }).array("photos", REVIEW_MAX_PHOTOS);

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();
    if (req.is("multipart/form-data"))
      await new Promise<void>((resolve, reject) =>
        this.upload(req, res, (err: unknown) => (err ? reject(mapError(err)) : resolve())),
      );
    return next.handle();
  }
}

function mapError(err: unknown): AppException {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE")
      return new AppException(
        CATALOG_ERROR_CODES.MEDIA_TOO_LARGE,
        "Photos can be up to 5 MB each.",
        HttpStatus.PAYLOAD_TOO_LARGE,
        [{ path: "photos", message: "Photos can be up to 5 MB each.", code: "too_large" }],
      );
    if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
      return AppException.validation([
        { path: "photos", message: `Add up to ${REVIEW_MAX_PHOTOS} photos`, code: "too_many" },
      ]);
  }
  return new AppException(
    ERROR_CODES.VALIDATION_FAILED,
    "Malformed upload.",
    HttpStatus.BAD_REQUEST,
  );
}

/**
 * Shoppers writing reviews (docs/APPS.md §3.3): through the signed link in review-request
 * emails, and the product page's form. Public.
 */
@ApiTags("storefront")
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store (UUID)" })
@Public()
@Controller("storefront")
export class ReviewRequestsController {
  constructor(
    private readonly storefront: StorefrontService,
    private readonly requests: ReviewRequestsService,
    private readonly form: ReviewFormService,
    private readonly limits: RateLimitService,
    private readonly videos: ReviewVideosService,
    private readonly emailEvents: ReviewEmailEventsService,
  ) {}

  @Post("review-email-events")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(reviewEmailEventSchema)
  @ApiOperation({
    summary: "Record an open or a click of a review request email; a click returns where to go",
  })
  async emailEvent(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(reviewEmailEventSchema)) body: ReviewEmailEventInput,
  ): Promise<DetailResponse<{ path: string | null }>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    return {
      data: await this.emailEvents.record(store.id, body.token, body.kind),
      request_id: String(req.id),
    };
  }

  /** Video uploads: 10 an hour per shopper address per store. */
  private async videoStore(req: Request, res: Response) {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    const ip = req.get("x-shopper-ip")?.slice(0, 64) || req.ip;
    await this.limits.hit(`review-video:${store.id}:${ip}`, 10, 3600);
    return store;
  }

  @Post("review-videos/uploads")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(reviewVideoStartSchema)
  @ApiHeader({ name: "X-Customer-Token", required: false })
  @ApiOperation({
    summary: "Start a review video upload (up to 60 s, 100 MB): where to send the file",
  })
  async startVideo(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(reviewVideoStartSchema)) body: ReviewVideoStartInput,
  ): Promise<DetailResponse<{ upload: DirectUpload | null }>> {
    const store = await this.videoStore(req, res);
    if (body.token) tokenParam(body.token);
    return {
      data: await this.videos.start(store.id, body, {
        customerToken: req.get("x-customer-token") ?? undefined,
      }),
      request_id: String(req.id),
    };
  }

  @Post("review-videos")
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(VideoCompleteInterceptor)
  @ApiConsumes("multipart/form-data")
  @ApiZodMultipartBody(reviewVideoCompleteSchema, {
    field: "poster",
    max: 1,
    description: "Cover frame (JPEG/PNG/WebP). Add the video as `file` for the `api` strategy.",
  })
  @ApiHeader({ name: "X-Customer-Token", required: false })
  @ApiOperation({
    summary: "Register a review video with its cover frame; send its id as video_id",
    description:
      "Multipart: `poster` (cover image), optional `file` (the video, for the `api` strategy), " +
      "filename, mime_type, checksum_sha256, width, height, duration_ms, and token or product_handle.",
  })
  async completeVideo(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DetailResponse<{ id: string; poster_url: string; duration_ms: number | null }>> {
    const store = await this.videoStore(req, res);
    const input = new ZodValidationPipe(reviewVideoCompleteSchema).transform(
      req.body ?? {},
    ) as ReviewVideoCompleteInput;
    if (input.token) tokenParam(input.token);
    const files = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
    return {
      data: await this.videos.complete(store.id, input, files.poster![0]!, files.file?.[0], {
        customerToken: req.get("x-customer-token") ?? undefined,
      }),
      request_id: String(req.id),
    };
  }

  private async store(req: Request, res: Response, token: string) {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    await this.limits.hit(`review-request:${token.slice(0, 22)}`, 60, 600);
    return store;
  }

  @Get("review-requests/:token")
  @ApiOperation({ summary: "The order's products to review, with any reviews already written" })
  async view(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("token") token: string,
  ): Promise<DetailResponse<ReviewRequestView>> {
    const store = await this.store(req, res, tokenParam(token));
    return { data: await this.requests.view(store.id, token), request_id: String(req.id) };
  }

  @Post("review-requests/:token/reviews")
  @HttpCode(HttpStatus.OK)
  @InvalidatesStorefront()
  @UseInterceptors(ReviewPhotosInterceptor)
  @ApiConsumes("multipart/form-data")
  @ApiZodMultipartBody(reviewRequestSubmitSchema, PHOTOS_BODY)
  @ApiOperation({ summary: "Write, or rewrite, the review of one product (up to 5 photos)" })
  async submit(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("token") token: string,
  ): Promise<DetailResponse<ReviewRequestSubmitResult>> {
    const store = await this.store(req, res, tokenParam(token));
    const input = new ZodValidationPipe(reviewRequestSubmitSchema).transform(
      req.body ?? {},
    ) as ReviewRequestSubmitInput;
    const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({
      buffer: f.buffer,
      originalname: f.originalname,
    }));
    const review = await this.requests.submit(store.id, token, input, files);
    return { data: { review }, request_id: String(req.id) };
  }

  @Post("products/:handle/reviews")
  @HttpCode(HttpStatus.CREATED)
  @InvalidatesStorefront()
  @UseInterceptors(ReviewPhotosInterceptor)
  @ApiConsumes("multipart/form-data")
  @ApiZodMultipartBody(storefrontReviewSubmitSchema, PHOTOS_BODY)
  @ApiHeader({ name: "X-Customer-Token", required: false })
  @ApiOperation({ summary: "A review from the product page's form, when the store allows it" })
  async writeOnProduct(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("handle", new ZodValidationPipe(handleSchema)) handle: string,
  ): Promise<DetailResponse<StorefrontReviewSubmitResult>> {
    res.setHeader("Cache-Control", NO_STORE);
    const store = await this.storefront.assertStore(req.get(HEADERS.STORE_ID));
    // Storefront servers share an IP; they forward the shopper's.
    const ip = req.get("x-shopper-ip")?.slice(0, 64) || req.ip;
    await this.limits.hit(`review-form:${store.id}:${ip}`, 20, 3600);
    const input = new ZodValidationPipe(storefrontReviewSubmitSchema).transform(
      req.body ?? {},
    ) as StorefrontReviewSubmitInput;
    const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({
      buffer: f.buffer,
      originalname: f.originalname,
    }));
    const data = await this.form.submit(store.id, handle, input, files, {
      customerToken: req.get("x-customer-token") ?? undefined,
      ip,
    });
    return { data, request_id: String(req.id) };
  }

  @Post("review-unsubscribe/:token")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "No more review emails to this address from the store" })
  async unsubscribe(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param("token") token: string,
  ): Promise<void> {
    const store = await this.store(req, res, tokenParam(token));
    await this.requests.unsubscribe(store.id, token);
  }
}

/** Sends due review requests and reminders (Bearer `CRON_SECRET`; hourly or daily). */
@ApiTags("internal")
@Public()
@Controller("internal/cron")
export class ReviewRequestsCronController {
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
