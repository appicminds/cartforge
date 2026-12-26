import { Inject, Injectable, Logger } from "@nestjs/common";
import { API_ENV, type ApiEnv } from "../config/env.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { storeSenderAddress } from "./email-domains.js";

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Replies go here (e.g. the store's contact email) instead of the no-reply sender. */
  replyTo?: string;
  /** Sender name shown in the inbox (a store's name). */
  fromName?: string;
  /**
   * The store the email is from: it comes from the store email (Settings → General) once
   * that email's domain is verified (Settings → Email), else from EMAIL_FROM.
   */
  storeId?: string;
  /** Extra headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
}

/** EMAIL_FROM with another display name: "Silsila Studio <no-reply@shopsyard.com>". */
export function senderWithName(emailFrom: string | undefined, name?: string): string | undefined {
  if (!emailFrom || !name) return emailFrom;
  const address = /<([^>]+)>/.exec(emailFrom)?.[1] ?? emailFrom.trim();
  const clean = name
    .replace(/["<>\r\n]/g, "")
    .trim()
    .slice(0, 80);
  return clean ? `"${clean}" <${address}>` : emailFrom;
}

/**
 * Outgoing email. EMAIL_PROVIDER=resend sends through Resend; "log" sends nothing
 * and — outside production only — writes the message to the log so links can be
 * followed during development. Failures are logged, never thrown to the caller,
 * so an email outage can't reveal whether an account exists.
 */
@Injectable()
export class Mailer {
  private readonly logger = new Logger(Mailer.name);

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
  ) {}

  /** The "from" for an email: the store's own address when it may send as it. */
  async sender(email: Pick<Email, "fromName" | "storeId">): Promise<string | undefined> {
    if (email.storeId) {
      const store = await this.prisma.store
        .findUnique({
          where: { id: email.storeId },
          select: { contact_email: true, email_domain: true, email_domain_status: true },
        })
        .catch(() => null);
      const own = store && storeSenderAddress(store);
      if (own) return senderWithName(own, email.fromName) ?? own;
    }
    return senderWithName(this.env.EMAIL_FROM, email.fromName);
  }

  get enabled(): boolean {
    return this.env.EMAIL_PROVIDER === "resend";
  }

  /** "sent": really delivered · "logged": development log · "off": nothing happens. */
  get mode(): "sent" | "logged" | "off" {
    if (this.enabled) return "sent";
    return this.env.NODE_ENV === "production" ? "off" : "logged";
  }

  async send(email: Email): Promise<boolean> {
    if (this.env.EMAIL_PROVIDER === "log") {
      if (this.env.NODE_ENV === "production")
        this.logger.warn(`Email to a user not sent: EMAIL_PROVIDER is "log" (${email.subject})`);
      else this.logger.log(`[email] to=${email.to} subject="${email.subject}"\n${email.text}`);
      return false;
    }
    try {
      const from = await this.sender(email);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [email.to],
          subject: email.subject,
          text: email.text,
          html: email.html,
          ...(email.replyTo ? { reply_to: email.replyTo } : {}),
          ...(email.headers ? { headers: email.headers } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        // Resend says why (unverified domain, bad key, bad "from"…); its reply holds no secrets.
        const reason = await res
          .text()
          .then((t) => t.replace(/\s+/g, " ").slice(0, 300))
          .catch(() => "");
        this.logger.error(
          `Email provider refused a message (${res.status}) from ${from ?? "(EMAIL_FROM not set)"}: ${reason}`,
        );
        return false;
      }
      return true;
    } catch (err) {
      this.logger.error(`Email provider unreachable: ${(err as Error).message}`);
      return false;
    }
  }
}
