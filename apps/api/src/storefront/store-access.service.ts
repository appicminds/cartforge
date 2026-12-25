import { createHash, timingSafeEqual } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ERROR_CODES } from "@cartforge/types";
import { AppException } from "../common/app-exception";
import { API_ENV, type ApiEnv } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { StoreAccessTokens, ThemePreviewTokens } from "./preview-token";

/** A pass from the password form lasts a month; a staff link a week. */
export const PASSWORD_PASS_TTL = 30 * 24 * 60 * 60;
export const STAFF_PASS_TTL = 7 * 24 * 60 * 60;
const STAFF = "staff";

/** Changes whenever the password does, so old passes stop working. */
const fingerprint = (storeId: string, password: string) =>
  createHash("sha256").update(`${storeId}\n${password}`).digest("base64url").slice(0, 22);

/**
 * Coming-soon mode: who may see the store while it's closed to shoppers. Passes are
 * signed tokens (no table); the storefront keeps them in a cookie and asks here.
 */
@Injectable()
export class StoreAccessService {
  private readonly passes: StoreAccessTokens;
  private readonly themePreviews: ThemePreviewTokens;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) env: ApiEnv,
  ) {
    this.passes = new StoreAccessTokens(env.SESSION_SECRET);
    this.themePreviews = new ThemePreviewTokens(env.SESSION_SECRET);
  }

  /** The password form: a pass when the password is right. */
  async unlock(storeId: string, password: string): Promise<{ token: string; expires: Date }> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { coming_soon_password: true },
    });
    const want = store?.coming_soon_password;
    const a = Buffer.from(fingerprint(storeId, password));
    const b = Buffer.from(fingerprint(storeId, want ?? "\u0000"));
    if (!want || !timingSafeEqual(a, b))
      throw new AppException(
        ERROR_CODES.VALIDATION_FAILED,
        "That password isn't right.",
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ path: "password", message: "That password isn't right." }],
      );
    return this.passes.sign(storeId, fingerprint(storeId, want), Date.now(), PASSWORD_PASS_TTL);
  }

  /** A link for staff to see the store while it's closed. */
  staffPass(storeId: string): { token: string; expires: Date } {
    return this.passes.sign(storeId, STAFF, Date.now(), STAFF_PASS_TTL);
  }

  /** Whether a pass (or a theme editor / preview token) lets its holder see the store. */
  async allowed(storeId: string, token: string): Promise<boolean> {
    if (this.themePreviews.verify(token, storeId)) return true;
    const subject = this.passes.verify(token, storeId);
    if (!subject) return false;
    if (subject === STAFF) return true;
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { coming_soon_password: true },
    });
    const pw = store?.coming_soon_password;
    return !!pw && fingerprint(storeId, pw) === subject;
  }

  /**
   * "Notify me" (coming-soon page) and the theme's popup: the email joins the store's
   * customers as a marketing subscriber, tagged with where it came from ("coming-soon",
   * "popup"). Existing customers are only opted in and tagged; nothing else changes.
   */
  async subscribe(storeId: string, email: string, tag = "coming-soon"): Promise<void> {
    const e = email.trim().toLowerCase();
    const existing = await this.prisma.customer.findUnique({
      where: { store_id_email: { store_id: storeId, email: e } },
      select: { id: true, tags: true },
    });
    if (existing) {
      await this.prisma.customer.update({
        where: { id: existing.id },
        data: {
          accepts_marketing: true,
          tags: existing.tags.includes(tag) ? existing.tags : [...existing.tags, tag],
        },
      });
      return;
    }
    await this.prisma.customer
      .create({
        data: { store_id: storeId, email: e, accepts_marketing: true, tags: [tag] },
      })
      // Two signups at once: the other one won; that's the same outcome.
      .catch((err: unknown) => {
        if ((err as { code?: string }).code !== "P2002") throw err;
      });
  }
}
