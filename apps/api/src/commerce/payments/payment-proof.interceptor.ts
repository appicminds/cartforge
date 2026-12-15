import {
  HttpStatus,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import multer from "multer";
import type { Observable } from "rxjs";
import { ERROR_CODES, PAYMENT_PROOF_MAX_BYTES } from "@cartforge/types";
import { AppException } from "../../common/app-exception";

const MB = Math.round(PAYMENT_PROOF_MAX_BYTES / (1024 * 1024));

/** One image in "screenshot" (up to 8 MB) plus an optional "reference" field. */
@Injectable()
export class PaymentProofInterceptor implements NestInterceptor {
  private readonly upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: PAYMENT_PROOF_MAX_BYTES, files: 1, fields: 4, fieldSize: 1024, parts: 6 },
    fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith("image/")),
  }).single("screenshot");

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();
    if (!req.is("multipart/form-data"))
      throw AppException.validation([
        { path: "screenshot", message: "Choose a screenshot of your payment.", code: "required" },
      ]);
    await new Promise<void>((resolve, reject) =>
      this.upload(req, res, (err: unknown) => (err ? reject(mapError(err)) : resolve())),
    );
    return next.handle();
  }
}

function mapError(err: unknown): AppException {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE")
    return new AppException(
      ERROR_CODES.VALIDATION_FAILED,
      `Screenshots can be up to ${MB} MB.`,
      HttpStatus.PAYLOAD_TOO_LARGE,
      [{ path: "screenshot", message: `Screenshots can be up to ${MB} MB.`, code: "too_large" }],
    );
  return AppException.validation([
    { path: "screenshot", message: "Upload one image of your payment.", code: "invalid" },
  ]);
}
