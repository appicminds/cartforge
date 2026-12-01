import {
  type CallHandler,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  type NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import multer from "multer";
import type { Observable } from "rxjs";
import { ERROR_CODES } from "@cartforge/types";
import { AppException } from "../common/app-exception";

export const CSV_MAX_BYTES = 15 * 1024 * 1024;

/** One CSV file in the multipart field "file", up to 15 MB, held in memory. */
@Injectable()
export class CsvUploadInterceptor implements NestInterceptor {
  private readonly upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: CSV_MAX_BYTES, files: 1, fields: 2, parts: 3 },
  }).single("file");

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();
    await new Promise<void>((resolve, reject) =>
      this.upload(req, res, (err: unknown) =>
        err
          ? reject(
              err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE"
                ? new AppException(
                    ERROR_CODES.VALIDATION_FAILED,
                    "CSV files can be up to 15 MB. Split it into smaller files.",
                    HttpStatus.PAYLOAD_TOO_LARGE,
                    [{ path: "file", message: "Up to 15 MB.", code: "too_large" }],
                  )
                : new AppException(
                    ERROR_CODES.VALIDATION_FAILED,
                    "Upload one CSV file in the “file” field.",
                    HttpStatus.BAD_REQUEST,
                  ),
            )
          : resolve(),
      ),
    );
    const f = req.file;
    if (!f)
      throw AppException.validation([
        { path: "file", message: "Choose a CSV file.", code: "required" },
      ]);
    const looksBinary = f.buffer.subarray(0, 4).toString("hex") === "504b0304"; // .xlsx is a zip
    if (looksBinary)
      throw AppException.validation([
        {
          path: "file",
          message: "This is an Excel file. In Excel choose File → Save As → CSV, then upload that.",
          code: "xlsx",
        },
      ]);
    return next.handle();
  }
}
