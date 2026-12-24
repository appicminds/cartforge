import { Injectable } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import type { EmailDomainRecord, EmailDomainView, StoreDomainEmail } from "@cartforge/types";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";
import {
  EmailDomains,
  domainOf,
  isFreeMail,
  storeSenderAddress,
  type ProviderDomain,
} from "./email-domains";
import { senderWithName } from "./mailer";

type StoreRow = {
  id: string;
  name: string;
  contact_email: string | null;
  email_domain: string | null;
  email_domain_ref: string | null;
  email_domain_status: string | null;
  email_domain_records: Prisma.JsonValue;
  email_domain_checked_at: Date | null;
};

const SELECT = {
  id: true,
  name: true,
  contact_email: true,
  email_domain: true,
  email_domain_ref: true,
  email_domain_status: true,
  email_domain_records: true,
  email_domain_checked_at: true,
} as const;

/** Settings → Email: verifying the store email's domain so emails come from that address. */
@Injectable()
export class StoreEmailDomainService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: EmailDomains,
  ) {}

  private load(storeId: string): Promise<StoreRow> {
    return this.prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: SELECT });
  }

  /** Why the store email can't be sent from, or null. */
  private blocker(s: StoreRow): string | null {
    const domain = domainOf(s.contact_email);
    if (!s.contact_email || !domain) return "Save a store email in Settings → General first.";
    if (isFreeMail(domain))
      return `Emails can't come from a ${domain} address: only the owner of a domain can send as it. Use an address on your own domain (like orders@yourstore.com) as the store email.`;
    if (domain === this.provider.platformDomain) return "That's the platform's own domain.";
    if (!this.provider.available) return "Sending email isn't set up on this installation yet.";
    return null;
  }

  view(s: StoreRow, fromEnv: string | undefined): EmailDomainView {
    const domain = domainOf(s.contact_email);
    const reason = this.blocker(s);
    const current = s.email_domain && s.email_domain === domain;
    const own = storeSenderAddress(s);
    return {
      contact_email: s.contact_email,
      domain,
      status: current
        ? ((s.email_domain_status as EmailDomainView["status"]) ?? "not_started")
        : reason
          ? "unavailable"
          : "none",
      reason: current ? null : reason,
      records: current ? ((s.email_domain_records as unknown as EmailDomainRecord[]) ?? []) : [],
      sending_from: own
        ? (senderWithName(own, s.name) ?? own)
        : (senderWithName(fromEnv, s.name) ?? null),
      checked_at: current ? (s.email_domain_checked_at?.toISOString() ?? null) : null,
    };
  }

  private async save(storeId: string, d: ProviderDomain | null): Promise<StoreRow> {
    return this.prisma.store.update({
      where: { id: storeId },
      data: d
        ? {
            email_domain: d.name.toLowerCase(),
            email_domain_ref: d.id,
            email_domain_status: d.status,
            email_domain_records: d.records as unknown as Prisma.InputJsonValue,
            email_domain_checked_at: new Date(),
          }
        : {
            email_domain: null,
            email_domain_ref: null,
            email_domain_status: null,
            email_domain_records: Prisma.DbNull,
            email_domain_checked_at: null,
          },
      select: SELECT,
    });
  }

  async get(storeId: string, fromEnv: string | undefined): Promise<EmailDomainView> {
    return this.view(await this.load(storeId), fromEnv);
  }

  /** Starts verifying the store email's domain: the provider gives the DNS records to add. */
  async start(storeId: string, fromEnv: string | undefined): Promise<EmailDomainView> {
    const s = await this.load(storeId);
    const reason = this.blocker(s);
    if (reason) throw AppException.conflict(reason);
    const domain = domainOf(s.contact_email)!;
    if (s.email_domain === domain && s.email_domain_ref)
      return this.view(
        await this.save(storeId, await this.provider.get(s.email_domain_ref)),
        fromEnv,
      );
    const taken = await this.prisma.store.findFirst({
      where: { email_domain: domain, id: { not: storeId } },
      select: { id: true, email_domain_ref: true, email_domain_status: true },
    });
    if (taken?.email_domain_status === "verified")
      throw AppException.conflict(
        `${domain} is already set up by another store. Contact support if it's yours.`,
      );
    // An unproven claim by another store must not block the real owner: only the owner can
    // add the DNS records, and the provider gives every claim its own key.
    if (taken) {
      if (taken.email_domain_ref) await this.provider.remove(taken.email_domain_ref);
      await this.save(taken.id, null);
    }
    // An earlier domain (the store email changed): let it go first.
    if (s.email_domain_ref) await this.provider.remove(s.email_domain_ref);
    return this.view(await this.save(storeId, await this.provider.add(domain)), fromEnv);
  }

  /** "Check now": asks the provider to look up the records, and keeps what it says. */
  async check(storeId: string, fromEnv: string | undefined): Promise<EmailDomainView> {
    const s = await this.load(storeId);
    if (!s.email_domain_ref || s.email_domain !== domainOf(s.contact_email))
      throw AppException.conflict("Start with “Send from my domain” first.");
    return this.view(
      await this.save(storeId, await this.provider.verify(s.email_domain_ref)),
      fromEnv,
    );
  }

  /**
   * Settings → Domains: the email side of a connected domain. When the store email is on it,
   * the domain is added to the provider (once), so its records can be shown beside the
   * website's; "sync" reads the provider's state, "check" asks it to look up the records now.
   * Null when this installation doesn't send email. Provider errors become the note.
   */
  async forDomain(
    storeId: string,
    domain: string,
    mode: "sync" | "check",
    fromEnv: string | undefined,
  ): Promise<{ email: StoreDomainEmail; records: EmailDomainRecord[] } | null> {
    if (!this.provider.available) return null;
    let s = await this.load(storeId);
    if (domainOf(s.contact_email) !== domain) {
      return {
        email: {
          status: "other_email",
          sending_from: this.view(s, fromEnv).sending_from,
          note: s.contact_email
            ? `Your store email is ${s.contact_email}. To send emails from ${domain}, change it in Settings → General to an address on it, like orders@${domain}.`
            : `To send emails from ${domain}, save a store email on it in Settings → General, like orders@${domain}.`,
        },
        records: [],
      };
    }
    let note: string | null = null;
    try {
      const started = s.email_domain === domain && !!s.email_domain_ref;
      if (!started) {
        if (!this.blocker(s)) {
          await this.start(storeId, fromEnv);
          s = await this.load(storeId);
        }
      } else if (s.email_domain_status !== "verified") {
        const ref = s.email_domain_ref!;
        s = await this.save(
          storeId,
          mode === "check" ? await this.provider.verify(ref) : await this.provider.get(ref),
        );
      }
    } catch (err) {
      note = (err as Error).message;
    }
    const v = this.view(s, fromEnv);
    return {
      email: { status: v.status, sending_from: v.sending_from, note: note ?? v.reason },
      records: v.records,
    };
  }

  /** The domain was disconnected from the store: emails go back to the platform's address. */
  async release(storeId: string, domain: string): Promise<void> {
    const s = await this.load(storeId);
    if (s.email_domain !== domain) return;
    if (s.email_domain_ref) await this.provider.remove(s.email_domain_ref);
    await this.save(storeId, null);
  }

  /** Back to the platform's address. */
  async stop(storeId: string, fromEnv: string | undefined): Promise<EmailDomainView> {
    const s = await this.load(storeId);
    if (s.email_domain_ref && s.email_domain !== this.provider.platformDomain)
      await this.provider.remove(s.email_domain_ref);
    return this.view(await this.save(storeId, null), fromEnv);
  }
}
