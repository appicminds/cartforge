import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import sharp from "sharp";
import { COMMERCE_ERROR_CODES, PAYMENT_PROOF_MAX } from "@cartforge/types";
import { MEDIA_MAX_DIMENSION } from "@cartforge/validation";
import { AppException } from "../../common/app-exception";
import { safeEqual, sha256 } from "../../auth/tokens";
import { sniffImageType } from "../../media/image-processor";
import { PrismaService } from "../../prisma/prisma.service";
import { PRIVATE_PREFIX, STORAGE_DRIVER, type StorageDriver } from "../../storage/storage.driver";
import { OrderMailer } from "../order-mailer";
import { acceptsPaymentProof } from "./payment-proof-rules";

/** Longest side of a stored screenshot: enough to read a transaction ID. */
const MAX_SIDE = 2400;

const notFound = () =>
  new AppException(COMMERCE_ERROR_CODES.ORDER_NOT_FOUND, "Order not found.", HttpStatus.NOT_FOUND);
const invalid = (message: string, code = "invalid") =>
  AppException.validation([{ path: "screenshot", message, code }]);

/**
 * Payment screenshots for bank and wallet transfers. The customer uploads one from the
 * order page (with the order's secret key); staff look at it and mark the order paid.
 * Files are re-encoded (no EXIF/GPS, no hidden payloads) and stored under "private/",
 * which the public file route refuses.
 */
@Injectable()
export class PaymentProofsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: OrderMailer,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
  ) {}

  async submit(
    storeId: string,
    orderId: string,
    key: string | undefined,
    file: { buffer: Buffer } | undefined,
    reference: string | null,
  ): Promise<void> {
    if (!key || key.length > 100) throw notFound();
    const o = await this.prisma.order.findFirst({
      where: { id: orderId, store_id: storeId },
      select: {
        id: true,
        access_key_hash: true,
        payment_method: true,
        payment_status: true,
        canceled_at: true,
        _count: { select: { payment_proofs: true } },
      },
    });
    if (!o?.access_key_hash || !safeEqual(o.access_key_hash, sha256(key))) throw notFound();
    if (!acceptsPaymentProof(o))
      throw new AppException(
        COMMERCE_ERROR_CODES.ORDER_NOT_FOUND,
        "This order doesn't need a payment screenshot.",
        HttpStatus.CONFLICT,
      );
    if (o._count.payment_proofs >= PAYMENT_PROOF_MAX)
      throw invalid(
        `You've already sent ${PAYMENT_PROOF_MAX} screenshots. The store will check them soon.`,
        "too_many",
      );
    if (!file?.buffer.length) throw invalid("Choose a screenshot of your payment.", "required");

    const image = await this.normalize(file.buffer);
    const storageKey = `${PRIVATE_PREFIX}stores/${storeId}/payment-proofs/${o.id}/${randomUUID()}.webp`;
    await this.storage.put(storageKey, image.body, "image/webp");
    try {
      await this.prisma.$transaction([
        this.prisma.paymentProof.create({
          data: {
            store_id: storeId,
            order_id: o.id,
            storage_key: storageKey,
            mime_type: "image/webp",
            size_bytes: image.body.length,
            width: image.width,
            height: image.height,
            reference,
          },
        }),
        this.prisma.orderEvent.create({
          data: {
            store_id: storeId,
            order_id: o.id,
            type: "payment_proof",
            message: `Customer uploaded a payment screenshot${reference ? ` (transaction ID ${reference})` : ""}`,
            data: { reference },
          },
        }),
      ]);
    } catch (err) {
      await this.storage.delete([{ key: storageKey, url: "" }]).catch(() => undefined);
      throw err;
    }
    void this.mailer.paymentProof(storeId, o.id, reference);
  }

  /** The screenshot itself, for staff (the controller checks permissions). */
  async file(storeId: string, orderId: string, proofId: string): Promise<Buffer> {
    const p = await this.prisma.paymentProof.findFirst({
      where: { id: proofId, order_id: orderId, store_id: storeId },
      select: { storage_key: true },
    });
    const body = p ? await this.storage.read(p.storage_key) : null;
    if (!body) throw AppException.notFound("Screenshot");
    return body;
  }

  private async normalize(input: Buffer) {
    if (!sniffImageType(input)) throw invalid("Upload a JPEG, PNG or WebP image.", "invalid_image");
    const limit = MEDIA_MAX_DIMENSION * MEDIA_MAX_DIMENSION;
    try {
      const { data, info } = await sharp(input, { limitInputPixels: limit })
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer({ resolveWithObject: true });
      return { body: data, width: info.width, height: info.height };
    } catch {
      throw invalid("This file couldn't be read as an image.", "invalid_image");
    }
  }
}
