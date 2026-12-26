import { Inject, Injectable, Logger } from "@nestjs/common";
import type { EmailDomainRecord } from "@cartforge/types";
import { AppException } from "../common/app-exception.js";
import { API_ENV, type ApiEnv } from "../config/env.js";

/** Mailbox providers whose addresses no store can send as (nobody can verify gmail.com). */
const FREE_MAIL =
  /^(gmail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|yandex|zoho|mail|inbox|qq|163|126)\.[a-z.]+$/i;

export const domainOf = (email: string | null | undefined): string | null => {
  const d = email?.trim().toLowerCase().split("@")[1];
  return d && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
};
export const isFreeMail = (domain: string) => FREE_MAIL.test(domain);

/**
 * The address a store's emails come from: its store email (Settings → General) once that
 * email's domain is verified, else null (the platform's EMAIL_FROM, with the store's name).
 */
export function storeSenderAddress(s: {
  contact_email: string | null;
  email_domain: string | null;
  email_domain_status: string | null;
}): string | null {
  const domain = domainOf(s.contact_email);
  return domain && s.email_domain_status === "verified" && s.email_domain === domain
    ? s.contact_email!.trim().toLowerCase()
    : null;
}

export interface ProviderDomain {
  id: string;
  name: string;
  status: string;
  records: EmailDomainRecord[];
}

type ResendRecord = {
  type?: string;
  name?: string;
  value?: string;
  priority?: number;
  status?: string;
};
type ResendDomain = { id: string; name: string; status: string; records?: ResendRecord[] };

/**
 * The email provider's (Resend) sending domains: add one, ask it to check the DNS records,
 * read its state. Needs a Resend API key with full access (a sending-only key can't manage
 * domains).
 */
@Injectable()
export class EmailDomains {
  private readonly logger = new Logger(EmailDomains.name);

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  get available(): boolean {
    return this.env.EMAIL_PROVIDER === "resend" && !!this.env.RESEND_API_KEY;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`https://api.resend.com${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      this.logger.error(`Email provider unreachable: ${(err as Error).message}`);
      throw AppException.conflict("The email service can't be reached right now. Try again soon.");
    }
    const text = await res.text().catch(() => "");
    if (!res.ok) {
      const reason = text.replace(/\s+/g, " ").slice(0, 300);
      this.logger.error(`Email provider refused ${method} ${path} (${res.status}): ${reason}`);
      if (res.status === 401 || res.status === 403)
        throw AppException.conflict(
          "The email service's API key can't manage domains (it needs full access). Ask the platform admin.",
        );
      throw AppException.conflict(`The email service refused this: ${reason || res.status}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  private view(d: ResendDomain): ProviderDomain {
    return {
      id: d.id,
      name: d.name,
      status: d.status,
      records: (d.records ?? []).map((r) => ({
        type: r.type ?? "TXT",
        name: r.name ?? "",
        value: r.value ?? "",
        priority: r.priority ?? null,
        status: r.status ?? "not_started",
      })),
    };
  }

  /** The domain of the platform's own sender (EMAIL_FROM): never a store's to add or remove. */
  get platformDomain(): string | null {
    const from = this.env.EMAIL_FROM ?? "";
    return domainOf(/<([^>]+)>/.exec(from)?.[1] ?? from);
  }

  /**
   * Adds the domain. One the account already has (the platform's, or another store's) is
   * refused: using it would let a store send as someone else without proving it owns it.
   */
  async add(name: string): Promise<ProviderDomain> {
    const list = await this.call<{ data?: ResendDomain[] }>("GET", "/domains");
    if (list.data?.some((d) => d.name.toLowerCase() === name))
      throw AppException.conflict(
        `${name} is already set up with the email service by someone else. Contact support if it's yours.`,
      );
    return this.view(await this.call<ResendDomain>("POST", "/domains", { name }));
  }

  async get(id: string): Promise<ProviderDomain> {
    return this.view(await this.call<ResendDomain>("GET", `/domains/${encodeURIComponent(id)}`));
  }

  /** Asks the provider to look up the DNS records now, then reads the result. */
  async verify(id: string): Promise<ProviderDomain> {
    await this.call("POST", `/domains/${encodeURIComponent(id)}/verify`);
    return this.get(id);
  }

  async remove(id: string): Promise<void> {
    await this.call("DELETE", `/domains/${encodeURIComponent(id)}`).catch(() => undefined);
  }
}
