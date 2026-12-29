import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma, type SignupForm } from "@cartforge/database";
import {
  ERROR_CODES,
  type SignupElement,
  type StorefrontSignupForm,
  type StorefrontSignupForms,
  type StorefrontSignupResult,
} from "@cartforge/types";
import type {
  PopupsSettings,
  StorefrontSignupEventInput,
  StorefrontSignupInput,
} from "@cartforge/validation";
import { AppException } from "@cartforge/server-kit/errors";
import { formatMoney } from "@cartforge/server-kit/money";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { Mailer } from "@cartforge/server-kit/mail/mailer";
import { StoreBrand } from "@cartforge/server-kit/mail/store-brand";
import { formImages } from "./popups-images";
import {
  CUSTOMER_SESSIONS,
  STOREFRONT_LINKS,
  type CustomerSessions,
  type StorefrontLinks,
} from "@cartforge/server-kit/host";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { RedisService } from "@cartforge/server-kit/redis";
import { confirmEmail, offerLabel, welcomeEmail } from "./popups-emails";
import { formView } from "./popups.service";

const DAY = 86_400_000;
/** Faster than this, a person can't have typed their email. */
const MIN_FORM_MS = 1500;
/** Where double opt-in is the norm (docs/APPS.md §7.8). */
const DOUBLE_OPT_IN_COUNTRIES = new Set(["DE", "AT", "CH", "LU"]);
/** No 0/O or 1/I: codes are read off phones and typed by hand. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const uniqueCode = () =>
  `WELCOME-${[...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("")}`;

export interface SignupContext {
  ip?: string;
  /** Two-letter country the storefront detected, when it knows. */
  country?: string;
  customerToken?: string;
}

/**
 * Popups on the storefront (docs/APPS.md §7.8): the forms that are on, view and close
 * counts, signup with consent, codes from Discounts, double opt-in and the welcome email.
 * Answers never include other shoppers' data.
 */
@Injectable()
export class PopupsStorefrontService {
  private readonly logger = new Logger(PopupsStorefrontService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly extensions: ExtensionsService,
    @Inject(CUSTOMER_SESSIONS) private readonly accounts: CustomerSessions,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    @Inject(STOREFRONT_LINKS) private readonly domains: StorefrontLinks,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private ipHash(ip: string | undefined): string | null {
    if (!ip) return null;
    return createHash("sha256").update(`${this.env.SESSION_SECRET}:popups-ip:${ip}`).digest("hex");
  }

  private async settings(storeId: string): Promise<PopupsSettings> {
    await this.extensions.assertInstalled(storeId, "popups");
    return (await this.extensions.settingsOf(storeId, "popups")) as PopupsSettings;
  }

  private consentText(s: PopupsSettings, storeName: string): string {
    return s.consent_text.replaceAll("{store}", storeName).slice(0, 600);
  }

  // ───────────── Forms ─────────────

  async forms(storeId: string, customerToken?: string): Promise<StorefrontSignupForms> {
    const s = await this.settings(storeId);
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true },
    });
    let subscribed = false;
    if (s.hide_from_subscribed && customerToken) {
      const id = await this.accounts.resolve(storeId, customerToken);
      if (id)
        subscribed = !!(await this.prisma.customer.findFirst({
          where: { id, store_id: storeId, accepts_marketing: true },
          select: { id: true },
        }));
    }
    const rows = subscribed
      ? []
      : await this.prisma.signupForm.findMany({
          where: { store_id: storeId, status: "on" },
          orderBy: { published_at: "asc" },
        });
    const mediaIds = new Set<string>();
    const views = rows.map(formView);
    for (const v of views) {
      if (v.design.media_id) mediaIds.add(v.design.media_id);
      for (const e of [...v.elements, ...v.success]) if (e.media_id) mediaIds.add(e.media_id);
    }
    const url = await formImages(this.prisma, storeId, mediaIds);
    const el = (e: SignupElement) => {
      const { media_id, ...rest } = e;
      return e.type === "image"
        ? { ...rest, image_url: (media_id && url.get(media_id)) || url.get("default") || null }
        : rest;
    };
    const now = Date.now();
    const live = views.filter((v) => !v.offer.ends_at || Date.parse(v.offer.ends_at) > now);
    const forms: StorefrontSignupForm[] = live.map((v) => {
      const { media_id, ...design } = v.design;
      const target = { ...v.target } as Partial<typeof v.target>;
      delete target.market_ids;
      return {
        id: v.id,
        type: v.type,
        design: {
          ...design,
          image_url: (media_id && url.get(media_id)) || url.get("default") || null,
        },
        elements: v.elements.map(el),
        success: v.success.map(el),
        teaser: v.teaser,
        offer: {
          type: v.offer.type,
          value: v.offer.value,
          min_subtotal_minor: v.offer.min_subtotal_minor,
        },
        trigger: v.trigger,
        target: target as StorefrontSignupForm["target"],
        wait_days: v.wait_days,
        // A countdown only ever counts to the offer's real end, the same for every shopper.
        ends_at: v.offer.ends_at,
      };
    });
    return { forms, consent_text: this.consentText(s, store.name), subscribed };
  }

  /** A view or close, counted once per shopper per form per day. */
  async event(storeId: string, formId: string, input: StorefrontSignupEventInput, ip?: string) {
    await this.settings(storeId);
    const form = await this.prisma.signupForm.findFirst({
      where: { id: formId, store_id: storeId, status: "on" },
      select: { id: true },
    });
    if (!form) throw AppException.notFound("Form");
    const day = new Date().toISOString().slice(0, 10);
    const who = this.ipHash(ip) ?? randomBytes(8).toString("hex");
    const first = await this.redis.set(
      `popups:${input.event}:${form.id}:${day}:${who}`,
      "1",
      "EX",
      2 * 86_400,
      "NX",
    );
    if (first !== "OK") return { counted: false };
    await this.bump(storeId, form.id, input.event === "view" ? "views" : "closes");
    return { counted: true };
  }

  private async bump(storeId: string, formId: string, col: "views" | "closes" | "signups") {
    const day = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const c = Prisma.raw(`"${col}"`);
    await this.prisma.$executeRaw`
      INSERT INTO "popups"."form_daily_stats" (form_id, store_id, day, ${c})
      VALUES (${formId}::uuid, ${storeId}::uuid, ${day}::date, 1)
      ON CONFLICT (form_id, day) DO UPDATE SET ${c} = form_daily_stats.${c} + 1`;
  }

  // ───────────── Signup ─────────────

  async signup(
    storeId: string,
    formId: string,
    input: StorefrontSignupInput,
    ctx: SignupContext,
  ): Promise<StorefrontSignupResult> {
    const s = await this.settings(storeId);
    const row = await this.prisma.signupForm.findFirst({
      where: { id: formId, store_id: storeId, status: "on" },
    });
    if (!row) throw AppException.notFound("Form");
    const form = formView(row);
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true, currency: true },
    });

    // What the form asks for decides what is required.
    const asks = (t: SignupElement["type"]) => form.elements.find((e) => e.type === t);
    const issues: { path: string; message: string; code: string }[] = [];
    for (const [t, key, label] of [
      ["first_name", "first_name", "Enter your first name"],
      ["phone", "phone", "Enter your phone number"],
      ["birthday", "birthday", "Enter your birthday"],
    ] as const) {
      if (asks(t)?.required && !input[key])
        issues.push({ path: key, message: label, code: "required" });
    }
    const consentEl = asks("consent");
    if (consentEl && !input.consent)
      issues.push({ path: "consent", message: "Tick the box to agree", code: "required" });
    if (issues.length) throw AppException.validation(issues);

    const okResult: StorefrontSignupResult = {
      status: "subscribed",
      code: null,
      code_ends_at: null,
    };
    // Bots fill the hidden field or answer instantly: they get a normal answer and nothing else.
    if (input.website.trim() || (input.elapsed_ms !== undefined && input.elapsed_ms < MIN_FORM_MS))
      return okResult;

    const lang = Object.keys(consentEl?.text ?? {})[0] ?? "en";
    const consentText = (consentEl?.text?.[lang] || this.consentText(s, store.name)).slice(0, 600);
    const email = input.email;
    const existing = await this.prisma.formSignup.findUnique({
      where: { store_id_email: { store_id: storeId, email } },
    });
    if (existing) {
      // Not confirmed yet: send the link again (once an hour at most).
      if (!existing.confirmed_at && this.needsConfirm(s, ctx.country, existing)) {
        if (
          !existing.confirm_sent_at ||
          Date.now() - existing.confirm_sent_at.getTime() > 3_600_000
        )
          await this.sendConfirm(storeId, existing.id, store.name, form.offer, store.currency);
        return { status: "confirm_email", code: null, code_ends_at: null };
      }
      return { status: "already", code: null, code_ends_at: null };
    }

    const doubleOptIn = this.needsConfirm(s, ctx.country, null);
    let signup;
    try {
      signup = await this.prisma.formSignup.create({
        data: {
          store_id: storeId,
          form_id: form.id,
          email,
          first_name: input.first_name || null,
          phone: input.phone || null,
          birthday: input.birthday ? new Date(`${input.birthday}T00:00:00Z`) : null,
          consent_text: consentText,
          ip_hash: this.ipHash(ctx.ip),
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
        return { status: "already", code: null, code_ends_at: null };
      throw err;
    }
    await this.bump(storeId, form.id, "signups");
    if (doubleOptIn) {
      await this.sendConfirm(storeId, signup.id, store.name, form.offer, store.currency);
      return { status: "confirm_email", code: null, code_ends_at: null };
    }
    return this.complete(storeId, signup.id, s);
  }

  private needsConfirm(
    s: PopupsSettings,
    country: string | undefined,
    existing: { confirm_sent_at: Date | null } | null,
  ): boolean {
    if (existing) return existing.confirm_sent_at !== null;
    if (s.double_opt_in === "always") return true;
    if (s.double_opt_in === "never") return false;
    return !!country && DOUBLE_OPT_IN_COUNTRIES.has(country.toUpperCase());
  }

  /** Confirmed (or no confirmation needed): marketing on, the code, the welcome email. */
  private async complete(
    storeId: string,
    signupId: string,
    s: PopupsSettings,
  ): Promise<StorefrontSignupResult> {
    const signup = await this.prisma.formSignup.findUniqueOrThrow({ where: { id: signupId } });
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true, currency: true, contact_email: true },
    });
    const formRow = signup.form_id
      ? await this.prisma.signupForm.findUnique({ where: { id: signup.form_id } })
      : null;
    const offer = formRow ? formView(formRow).offer : null;

    const customer = await this.prisma.customer.upsert({
      where: { store_id_email: { store_id: storeId, email: signup.email } },
      create: {
        store_id: storeId,
        email: signup.email,
        first_name: signup.first_name,
        phone: signup.phone,
        accepts_marketing: true,
      },
      update: { accepts_marketing: true },
      select: { id: true, first_name: true, phone: true },
    });
    if ((!customer.first_name && signup.first_name) || (!customer.phone && signup.phone))
      await this.prisma.customer.update({
        where: { id: customer.id },
        data: {
          ...(!customer.first_name && signup.first_name && { first_name: signup.first_name }),
          ...(!customer.phone && signup.phone && { phone: signup.phone }),
        },
        // Only the id back: app_popups may not read the rest of a customer (docs/DEPLOY-SERVER.md).
        select: { id: true },
      });

    let code: string | null = signup.code;
    let ends: Date | null = null;
    if (!code && offer && offer.type !== "none" && formRow) {
      const d = await this.codeFor(storeId, formRow, offer);
      code = d?.code ?? null;
      ends = d?.ends_at ?? null;
      if (d)
        await this.prisma.formSignup.update({
          where: { id: signup.id },
          data: { code: d.code, discount_id: d.id },
        });
    }
    await this.prisma.formSignup.update({
      where: { id: signup.id },
      data: {
        customer_id: customer.id,
        ...(signup.confirm_sent_at && { confirmed_at: new Date() }),
      },
    });

    if (s.welcome_email) {
      try {
        const money = (m: number) => formatMoney(BigInt(m), store.currency);
        const mail = welcomeEmail(await this.brands.of(storeId, store.name), {
          storeName: store.name,
          firstName: signup.first_name,
          offer: offer ? offerLabel(offer, money) : null,
          code,
          ends:
            ends?.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) ??
            null,
          minimum: offer?.min_subtotal_minor ? money(offer.min_subtotal_minor) : null,
          shop: await this.domains.storefrontLink(storeId, "/"),
        });
        await this.mailer.send({
          to: signup.email,
          fromName: store.name,
          storeId,
          replyTo: store.contact_email ?? undefined,
          ...mail,
        });
      } catch (err) {
        this.logger.error(`Welcome email failed: ${(err as Error).message}`);
      }
    }
    return { status: "subscribed", code, code_ends_at: ends?.toISOString() ?? null };
  }

  /**
   * The code for one signup: a new one-time discount ("unique"), or the form's shared
   * code, whose discount is made the first time (or the merchant's own one is used).
   */
  private async codeFor(
    storeId: string,
    form: SignupForm,
    offer: ReturnType<typeof formView>["offer"],
  ): Promise<{ id: string; code: string; ends_at: Date | null } | null> {
    const kind = offer.type === "free_shipping" ? "shipping" : "order";
    const base = {
      store_id: storeId,
      method: "code",
      kind,
      value_type: offer.type === "fixed" ? "fixed" : "percent",
      value: BigInt(
        offer.type === "percent" ? offer.value * 100 : offer.type === "fixed" ? offer.value : 0,
      ),
      target: { all: true, product_ids: [], collection_ids: [] },
      min_subtotal_minor: offer.min_subtotal_minor ? BigInt(offer.min_subtotal_minor) : null,
    };
    if (offer.codes === "shared" && offer.shared_code) {
      const found = await this.prisma.discount.findUnique({
        where: { store_id_code: { store_id: storeId, code: offer.shared_code } },
        select: { id: true, code: true, ends_at: true },
      });
      if (found) return { id: found.id, code: found.code!, ends_at: found.ends_at };
      try {
        const d = await this.prisma.discount.create({
          data: {
            ...base,
            title: `Popups: ${form.name}`.slice(0, 120),
            code: offer.shared_code,
            once_per_customer: true,
          },
        });
        await this.prisma.signupForm.update({
          where: { id: form.id },
          data: { discount_id: d.id },
        });
        return { id: d.id, code: d.code!, ends_at: null };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
          return this.codeFor(storeId, form, offer);
        throw err;
      }
    }
    const ends_at = offer.expires_days ? new Date(Date.now() + offer.expires_days * DAY) : null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const d = await this.prisma.discount.create({
          data: {
            ...base,
            title: `Popups: ${form.name}`.slice(0, 120),
            code: uniqueCode(),
            ends_at,
            usage_limit: 1,
            once_per_customer: true,
          },
        });
        return { id: d.id, code: d.code!, ends_at };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }
    return null;
  }

  // ───────────── Double opt-in ─────────────

  private sign(id: string) {
    return createHmac("sha256", this.env.SESSION_SECRET)
      .update(`popups-confirm:${id}`)
      .digest()
      .subarray(0, 16);
  }

  confirmToken(id: string): string {
    const bytes = Buffer.from(id.replace(/-/g, ""), "hex");
    return `${bytes.toString("base64url")}.${this.sign(id).toString("base64url")}`;
  }

  private readToken(token: string): string | null {
    const m = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/.exec(token);
    if (!m) return null;
    const hex = Buffer.from(m[1]!, "base64url").toString("hex");
    if (hex.length !== 32) return null;
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    const given = Buffer.from(m[2]!, "base64url");
    const want = this.sign(id);
    return given.length === want.length && timingSafeEqual(given, want) ? id : null;
  }

  private async sendConfirm(
    storeId: string,
    signupId: string,
    storeName: string,
    offer: ReturnType<typeof formView>["offer"],
    currency: string,
  ): Promise<void> {
    const signup = await this.prisma.formSignup.update({
      where: { id: signupId },
      data: { confirm_sent_at: new Date() },
      select: { email: true },
    });
    const link = await this.domains.storefrontLink(
      storeId,
      `/pages/confirm-email?token=${this.confirmToken(signupId)}`,
    );
    if (!link) return;
    try {
      const mail = confirmEmail(await this.brands.of(storeId, storeName), {
        storeName,
        link,
        offer: offerLabel(offer, (m) => formatMoney(BigInt(m), currency)),
      });
      await this.mailer.send({ to: signup.email, fromName: storeName, storeId, ...mail });
    } catch (err) {
      this.logger.error(`Confirm email failed: ${(err as Error).message}`);
    }
  }

  /** The link in the confirm email. Confirming twice shows the same code again. */
  async confirm(storeId: string, token: string): Promise<StorefrontSignupResult> {
    const s = await this.settings(storeId);
    const id = this.readToken(token);
    const signup = id
      ? await this.prisma.formSignup.findFirst({ where: { id, store_id: storeId } })
      : null;
    if (!signup)
      throw new AppException(
        ERROR_CODES.NOT_FOUND,
        "This link doesn't work. Sign up again to get a new one.",
        HttpStatus.NOT_FOUND,
      );
    if (signup.confirmed_at) {
      const d = signup.discount_id
        ? await this.prisma.discount.findUnique({
            where: { id: signup.discount_id },
            select: { ends_at: true },
          })
        : null;
      return {
        status: "subscribed",
        code: signup.code,
        code_ends_at: d?.ends_at?.toISOString() ?? null,
      };
    }
    return this.complete(storeId, signup.id, s);
  }
}
