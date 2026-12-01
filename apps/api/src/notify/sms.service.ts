import { Inject, Injectable, Logger } from "@nestjs/common";
import type { SmsSettingsView } from "@cartforge/types";
import type { SmsSettingsInput } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { SecretBox } from "../common/secret-box";
import { API_ENV, type ApiEnv } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";

/** How the SMS driver reaches the network (swapped in tests). */
export interface SmsHttp {
  post(
    url: string,
    init: { headers: Record<string, string>; body: string },
  ): Promise<{
    ok: boolean;
    status: number;
    text: () => Promise<string>;
  }>;
}
export const SMS_HTTP = Symbol("SMS_HTTP");
export const fetchSmsHttp: SmsHttp = {
  post: (url, init) => fetch(url, { method: "POST", ...init, signal: AbortSignal.timeout(15_000) }),
};

interface TwilioCreds {
  account_sid: string;
  auth_token: string;
}

/**
 * Text messages from the store (POS-2 receipts). Drivers: "twilio" (works in Pakistan and
 * most countries) and "log" (development: nothing is sent, messages are kept in memory and
 * logged). Each store sets its own provider under Settings → SMS.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly box: SecretBox;
  /** "log" driver: what would have been sent (newest last). */
  readonly logged: { store_id: string; to: string; body: string }[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(API_ENV) env: ApiEnv,
    @Inject(SMS_HTTP) private readonly http: SmsHttp,
  ) {
    this.box = new SecretBox(env.APP_ENCRYPTION_KEY);
  }

  async get(storeId: string): Promise<SmsSettingsView | null> {
    const s = await this.prisma.smsSettings.findUnique({ where: { store_id: storeId } });
    return s
      ? {
          provider: s.provider as SmsSettingsView["provider"],
          sender: s.sender,
          enabled: s.enabled,
          has_credentials: Boolean(s.credentials),
        }
      : null;
  }

  async save(
    storeId: string,
    input: SmsSettingsInput,
    actor: { user_id: string; request_id?: string },
  ): Promise<SmsSettingsView> {
    const existing = await this.prisma.smsSettings.findUnique({ where: { store_id: storeId } });
    const credentials =
      input.provider === "twilio" && input.account_sid && input.auth_token
        ? this.box.seal(
            JSON.stringify({ account_sid: input.account_sid, auth_token: input.auth_token }),
          )
        : input.provider === "twilio"
          ? (existing?.credentials ?? null)
          : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.smsSettings.upsert({
        where: { store_id: storeId },
        create: {
          store_id: storeId,
          provider: input.provider,
          sender: input.sender,
          enabled: input.enabled,
          credentials,
          updated_by: actor.user_id,
        },
        update: {
          provider: input.provider,
          sender: input.sender,
          enabled: input.enabled,
          credentials,
          updated_by: actor.user_id,
        },
      });
      await this.audit.recordIn(tx, {
        action: "sms_settings.updated",
        resource_type: "store",
        resource_id: storeId,
        store_id: storeId,
        actor_user_id: actor.user_id,
        metadata: { provider: input.provider, credentials_changed: Boolean(input.auth_token) },
        request_id: actor.request_id,
      });
    });
    return (await this.get(storeId))!;
  }

  /** Sends one text. False when the store has no working SMS setup (nothing is sent). */
  async send(storeId: string, to: string, body: string): Promise<boolean> {
    const s = await this.prisma.smsSettings.findUnique({ where: { store_id: storeId } });
    if (!s?.enabled) return false;
    if (s.provider === "log") {
      this.logged.push({ store_id: storeId, to, body });
      this.logger.log(`SMS (log driver) to ${to}: ${body}`);
      return true;
    }
    if (s.provider !== "twilio" || !s.credentials) return false;
    const c = JSON.parse(this.box.open(s.credentials)) as TwilioCreds;
    const res = await this.http.post(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.account_sid)}/Messages.json`,
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${c.account_sid}:${c.auth_token}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ From: s.sender, To: to, Body: body }).toString(),
      },
    );
    if (!res.ok) {
      this.logger.warn(`SMS to ${to} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
      return false;
    }
    return true;
  }
}
