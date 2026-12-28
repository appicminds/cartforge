import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { StoreDomain } from "@cartforge/database";
import {
  PLATFORM_ERROR_CODES,
  type DomainCheckView,
  type DomainConnectView,
  type EmailDomainRecord,
  type ResolvedStore,
  type StoreDomainEmail,
  type StoreDomainView,
} from "@cartforge/types";
import { AuditService } from "../audit/audit.service";
import { AppException } from "../common/app-exception";
import { API_ENV, type ApiEnv } from "../config/env";
import { StoreEmailDomainService } from "../mail/store-email-domain.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  DNS_RESOLVER,
  DOMAIN_PROVIDER,
  type DnsResolver,
  type DomainProvider,
} from "./domain-provider";
import { DomainConnect, type DomainConnectService } from "./domain-connect";
import { verificationToken } from "./provisioning.service";

export interface DomainActor {
  store_id: string;
  user_id: string;
  request_id: string;
}

export const TXT_PREFIX = "_shopsyard-verify";
const TXT_VALUE = "shopsyard-verify";
/** Accepted too, so domains set up before the rename still verify. */
const LEGACY_TXT_PREFIX = "_cartforge-verify";
const LEGACY_TXT_VALUE = "cartforge-verify";

/**
 * A root domain (example.com, brand.com.pk) can't hold a CNAME at most DNS
 * providers, so it gets an A record; anything deeper (www.example.com) a CNAME.
 */
/** The domain store emails would come from for a connected hostname: www.brand.com → brand.com. */
export const emailDomainFor = (hostname: string) => hostname.replace(/^www\./, "");

type DomainEmail = { email: StoreDomainEmail; records: EmailDomainRecord[] } | null;

function emailPurpose(r: EmailDomainRecord): string {
  if (r.type === "MX") return "Email: receives bounced emails";
  if (r.type === "CNAME") return "Email: lets ShopsYard send as your domain";
  if (r.name.includes("_domainkey")) return "Email: signs your store's emails (DKIM)";
  if (/^v=spf1/i.test(r.value)) return "Email: lets ShopsYard send as your domain (SPF)";
  return "Email: lets your store send as your domain";
}

/** The zone a DNS provider manages for a hostname: shop.brand.com.pk → brand.com.pk. */
export function zoneOf(hostname: string): string {
  const labels = hostname.split(".");
  const cc = labels.length >= 3 && /^(co|com|net|org|gov|edu|ac)$/.test(labels.at(-2)!);
  return labels.slice(cc ? -3 : -2).join(".");
}

/** A record's name as DNS providers ask for it: without the zone, "@" for the zone itself. */
const hostIn = (name: string, zone: string) =>
  name === zone ? "@" : name.endsWith(`.${zone}`) ? name.slice(0, -(zone.length + 1)) : name;

const emailGroup = (r: EmailDomainRecord): StoreDomainView["dns"][number]["group"] =>
  r.name.includes("_domainkey") ? "dkim" : "sending";

export function isRootDomain(hostname: string): boolean {
  const labels = hostname.split(".");
  if (labels.length <= 2) return true;
  // brand.co.uk, brand.com.pk: a short second-level label under a country code.
  return labels.length === 3 && labels[1]!.length <= 3 && labels[2]!.length === 2;
}

const notFound = () =>
  new AppException(
    PLATFORM_ERROR_CODES.DOMAIN_NOT_FOUND,
    "Domain not found.",
    HttpStatus.NOT_FOUND,
  );

/**
 * Store domains (P1): the automatic platform subdomain plus merchant-owned
 * domains proven by a DNS TXT record. A hostname serves at most one store;
 * an unverified claim never blocks the real owner.
 */
@Injectable()
export class DomainsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(DOMAIN_PROVIDER) private readonly provider: DomainProvider,
    @Inject(DNS_RESOLVER) private readonly dns: DnsResolver,
    private readonly emailDomains: StoreEmailDomainService,
    private readonly domainConnect: DomainConnect,
  ) {}

  private cnameTarget(): string | null {
    return (
      this.env.PLATFORM_CNAME_TARGET ??
      (this.env.PLATFORM_DOMAIN ? `stores.${this.env.PLATFORM_DOMAIN}` : null)
    );
  }

  /** The email side of a custom domain; never stops the website side from working. */
  private async emailFor(d: StoreDomain, mode: "sync" | "check"): Promise<DomainEmail> {
    if (d.kind !== "custom") return null;
    try {
      return await this.emailDomains.forDomain(
        d.store_id,
        emailDomainFor(d.hostname),
        mode,
        this.env.EMAIL_FROM,
      );
    } catch {
      return null;
    }
  }

  toView(d: StoreDomain, mail: DomainEmail = null): StoreDomainView {
    const dns: Omit<StoreDomainView["dns"][number], "host">[] = [];
    if (d.kind === "custom") {
      dns.push({
        type: "TXT",
        name: `${TXT_PREFIX}.${d.hostname}`,
        value: `${TXT_VALUE}=${d.verification_token}`,
        purpose: "Proves you own the domain",
        group: "website",
      });
      const target = this.cnameTarget();
      const ip = this.env.PLATFORM_IP;
      if (ip && isRootDomain(d.hostname))
        dns.push({
          type: "A",
          name: d.hostname,
          value: ip,
          purpose: "Sends visitors to your store",
          group: "website",
        });
      else if (target)
        dns.push({
          type: "CNAME",
          name: d.hostname,
          value: target,
          purpose: isRootDomain(d.hostname)
            ? "Sends visitors to your store (use ALIAS/ANAME for a root domain)"
            : "Sends visitors to your store",
          group: "website",
        });
    }
    const emailDomain = emailDomainFor(d.hostname);
    for (const r of mail?.records ?? []) {
      if (!["TXT", "CNAME", "A", "MX"].includes(r.type)) continue;
      const bare = r.name.replace(/\.$/, "");
      // An MX on the domain itself is for receiving email at the provider: adding it would
      // take the merchant's own inbox (Gmail, Outlook…) away. Sending never needs it.
      if (r.type === "MX" && (!bare || bare === "@" || bare === emailDomain)) continue;
      dns.push({
        type: r.type as StoreDomainView["dns"][number]["type"],
        name:
          !bare || bare === "@"
            ? emailDomain
            : bare === emailDomain || bare.endsWith(`.${emailDomain}`)
              ? bare
              : `${bare}.${emailDomain}`,
        value: r.value,
        ...(r.priority != null && { priority: r.priority }),
        purpose: emailPurpose(r),
        group: emailGroup(r),
        status: r.status,
      });
    }
    if (mail?.records.length)
      dns.push({
        type: "TXT",
        name: `_dmarc.${emailDomain}`,
        value: "v=DMARC1; p=none;",
        purpose: "Email: recommended, keeps store emails out of spam (DMARC)",
        group: "dmarc",
        optional: true,
      });
    return {
      email: mail?.email ?? null,
      dns: dns.map((r) => ({ ...r, host: hostIn(r.name, zoneOf(d.hostname)) })),
      id: d.id,
      hostname: d.hostname,
      kind: d.kind,
      status: d.status,
      is_primary: d.is_primary,
      verified_at: d.verified_at?.toISOString() ?? null,
      created_at: d.created_at.toISOString(),
      last_error: d.last_error,
    };
  }

  /**
   * For a domain being set up, what DNS answers today for each website record, so the page shows
   * only what's still missing or wrong ("Current value → Update to"), like Shopify does.
   */
  private async withCurrent(v: StoreDomainView): Promise<StoreDomainView> {
    if (v.kind !== "custom" || v.status !== "pending") return v;
    const norm = (x: string) => x.replace(/\.$/, "").toLowerCase();
    const ask = async (r: StoreDomainView["dns"][number]): Promise<string[] | null> => {
      try {
        if (r.type === "TXT") return (await this.dns.resolveTxt(r.name)).map((p) => p.join(""));
        if (r.type === "A" && this.dns.resolve4) return await this.dns.resolve4(r.name);
        if (r.type === "CNAME" && this.dns.resolveCname) return await this.dns.resolveCname(r.name);
        return null;
      } catch (err) {
        const code = (err as { code?: string }).code;
        return code === "ENOTFOUND" || code === "ENODATA" ? [] : null;
      }
    };
    const dns = await Promise.all(
      v.dns.map(async (r) => {
        if (r.group !== "website") return r;
        const current = await ask(r);
        if (current === null) return r;
        const ok =
          r.type === "TXT"
            ? current.includes(r.value)
            : current.length === 1 && norm(current[0]!) === norm(r.value);
        return { ...r, current, ok };
      }),
    );
    return { ...v, dns };
  }

  async list(storeId: string): Promise<StoreDomainView[]> {
    const rows = await this.prisma.storeDomain.findMany({
      where: { store_id: storeId },
      orderBy: [{ is_primary: "desc" }, { kind: "asc" }, { created_at: "asc" }],
    });
    // www.brand.com and brand.com share one email domain: look it up once.
    const mail = new Map<string, Promise<DomainEmail>>();
    return Promise.all(
      rows.map(async (d) => {
        const key = emailDomainFor(d.hostname);
        if (!mail.has(key)) mail.set(key, this.emailFor(d, "sync"));
        return this.withCurrent(this.toView(d, d.kind === "custom" ? await mail.get(key)! : null));
      }),
    );
  }

  async add(hostname: string, actor: DomainActor): Promise<StoreDomainView> {
    const pd = this.env.PLATFORM_DOMAIN;
    if (pd && (hostname === pd || hostname.endsWith(`.${pd}`))) {
      throw new AppException(
        PLATFORM_ERROR_CODES.DOMAIN_RESERVED,
        `Addresses on ${pd} are managed by the platform.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ path: "hostname", message: `Use your own domain, not one on ${pd}.`, code: "reserved" }],
      );
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.storeDomain.findUnique({ where: { hostname } });
      if (existing) {
        if (existing.store_id === actor.store_id) return existing;
        if (existing.status === "active") {
          throw AppException.conflict(
            "This domain is connected to another store.",
            [
              {
                path: "hostname",
                message: "This domain is already connected to another store.",
                code: "taken",
              },
            ],
            PLATFORM_ERROR_CODES.DOMAIN_TAKEN,
          );
        }
        // An unproven claim by someone else must not block the real owner.
        await tx.storeDomain.delete({ where: { id: existing.id } });
      }
      const d = await tx.storeDomain.create({
        data: {
          store_id: actor.store_id,
          hostname,
          kind: "custom",
          status: "pending",
          verification_token: verificationToken(),
        },
      });
      await this.record(tx, actor, "domain.added", d.id, { hostname });
      return d;
    });
    // The email records go in the same trip to the DNS provider as the website's.
    return this.withCurrent(this.toView(created, await this.emailFor(created, "sync")));
  }

  /**
   * One-click setup: the merchant's DNS provider adds the records after they approve there. For
   * brand.com and www.brand.com (both get the store); deeper hostnames are set up by hand.
   */
  async connectLink(id: string, storeId: string): Promise<DomainConnectView> {
    const d = await this.prisma.storeDomain.findFirst({ where: { id, store_id: storeId } });
    if (!d) throw notFound();
    const none = { available: false, provider: null, url: null, covers_email: false };
    if (d.kind !== "custom") return none;
    const zone = zoneOf(d.hostname);
    const [ns, link] = await Promise.all([
      this.domainConnect.nameservers(zone),
      this.oneClick(d, zone),
    ]);
    return { ...link, managed_by: ns.name, dns_url: ns.url };
  }

  /** Before connecting: whether the domain is registered (and where to buy it if not). */
  async check(hostname: string): Promise<DomainCheckView> {
    return this.domainConnect.check(hostname, zoneOf(hostname));
  }

  private async oneClick(d: StoreDomain, zone: string): Promise<DomainConnectView> {
    const none = { available: false, provider: null, url: null, covers_email: false };
    if (!this.domainConnect.enabled) return none;
    if (d.hostname !== zone && d.hostname !== `www.${zone}`) return none;

    // The templates (infrastructure/domain-connect) fix every name and the fixed part of each
    // value; only what differs per store or per server goes in as a variable.
    const ip = this.env.PLATFORM_IP;
    const target = this.cnameTarget();
    const website =
      d.status === "pending" && ip && target
        ? {
            params: { ip, target, verify: d.verification_token },
            groups: ["site", d.hostname === zone ? "verify-apex" : "verify-www"],
          }
        : null;

    // Resend's records, when they are exactly what the email template writes.
    const view = this.toView(d, await this.emailFor(d, "sync"));
    const mail = view.dns.filter((r) => r.group === "dkim" || r.group === "sending");
    const find = (type: string, host: string) =>
      mail.find((r) => r.type === type && r.host === host);
    const dkimkey = find("TXT", "resend._domainkey")?.value.match(/^p=([A-Za-z0-9+/=]+)$/)?.[1];
    const mx = find("MX", "send");
    const region = mx?.value.match(/^feedback-smtp\.([a-z0-9-]+)\.amazonses\.com$/)?.[1];
    const spf = find("TXT", "send");
    const rsend = find("CNAME", "rsend");
    const email =
      mail.some((r) => r.status !== "verified") &&
      mail.length === 4 &&
      dkimkey &&
      region &&
      mx?.priority === 10 &&
      spf?.value.split(/\s+/).includes("include:amazonses.com") &&
      rsend
        ? { dkimkey, region, rsend: rsend.value }
        : null;

    const options: {
      service: DomainConnectService;
      params: Record<string, string>;
      groups?: string[];
    }[] = [];
    if (website && email)
      options.push({
        service: "website-email",
        params: { ...website.params, ...email },
        groups: [...website.groups, "email"],
      });
    if (website) options.push({ service: "website", ...website });
    else if (email) options.push({ service: "email", params: email });
    if (options.length === 0) return none;
    const admin = (this.env.ADMIN_URL ?? this.env.ADMIN_ORIGIN[0]!).replace(/\/+$/, "");
    return this.domainConnect.link({
      zone,
      options,
      redirectUri: `${admin}/admin/settings/domains/${d.id}?domain_connect=1`,
      state: d.id,
    });
  }

  async verify(id: string, actor: DomainActor): Promise<StoreDomainView> {
    const d = await this.prisma.storeDomain.findFirst({ where: { id, store_id: actor.store_id } });
    if (!d) throw notFound();
    // "Verify" checks the email records too, so one button covers everything in the table.
    const mail = await this.emailFor(d, "check");
    if (d.status === "active") return this.toView(d, mail);
    const lookup = async (name: string) => {
      try {
        return (await this.dns.resolveTxt(name)).map((parts) => parts.join(""));
      } catch {
        return [];
      }
    };
    const found =
      (await lookup(`${TXT_PREFIX}.${d.hostname}`)).includes(
        `${TXT_VALUE}=${d.verification_token}`,
      ) ||
      (await lookup(`${LEGACY_TXT_PREFIX}.${d.hostname}`)).includes(
        `${LEGACY_TXT_VALUE}=${d.verification_token}`,
      );
    if (!found) {
      const msg =
        "We couldn't find the TXT record yet. DNS changes can take a few minutes, sometimes up to 48 hours.";
      await this.prisma.storeDomain.update({ where: { id }, data: { last_error: msg } });
      throw new AppException(
        PLATFORM_ERROR_CODES.DOMAIN_NOT_VERIFIED,
        msg,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    // Someone else may have verified the same hostname first.
    const clash = await this.prisma.storeDomain.findFirst({
      where: { hostname: d.hostname, status: "active", NOT: { id } },
    });
    if (clash)
      throw AppException.conflict(
        "This domain is connected to another store.",
        [],
        PLATFORM_ERROR_CODES.DOMAIN_TAKEN,
      );
    try {
      await this.provider.attach(d.hostname);
    } catch (err) {
      const msg = (err as Error).message.slice(0, 300);
      await this.prisma.storeDomain.update({ where: { id }, data: { last_error: msg } });
      throw new AppException(PLATFORM_ERROR_CODES.DOMAIN_NOT_VERIFIED, msg, HttpStatus.BAD_GATEWAY);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      // The merchant's own domain takes over from the free platform address (links,
      // emails, sitemaps); a custom domain that is already primary stays primary.
      const primary = await tx.storeDomain.findFirst({
        where: { store_id: actor.store_id, is_primary: true, status: "active" },
        select: { kind: true },
      });
      const becomePrimary = !primary || primary.kind === "platform";
      if (becomePrimary)
        await tx.storeDomain.updateMany({
          where: { store_id: actor.store_id, is_primary: true },
          data: { is_primary: false },
        });
      const u = await tx.storeDomain.update({
        where: { id },
        data: {
          status: "active",
          verified_at: new Date(),
          last_error: null,
          is_primary: becomePrimary,
        },
      });
      await this.record(tx, actor, "domain.verified", id, { hostname: d.hostname });
      return u;
    });
    return this.toView(updated, mail);
  }

  async makePrimary(id: string, actor: DomainActor): Promise<StoreDomainView[]> {
    await this.prisma.$transaction(async (tx) => {
      const d = await tx.storeDomain.findFirst({ where: { id, store_id: actor.store_id } });
      if (!d) throw notFound();
      if (d.status !== "active")
        throw new AppException(
          PLATFORM_ERROR_CODES.DOMAIN_NOT_VERIFIED,
          "Verify this domain before making it primary.",
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      await tx.storeDomain.updateMany({
        where: { store_id: actor.store_id },
        data: { is_primary: false },
      });
      await tx.storeDomain.update({ where: { id }, data: { is_primary: true } });
      await this.record(tx, actor, "domain.primary_changed", id, { hostname: d.hostname });
    });
    return this.list(actor.store_id);
  }

  async remove(id: string, actor: DomainActor): Promise<void> {
    const d = await this.prisma.storeDomain.findFirst({ where: { id, store_id: actor.store_id } });
    if (!d) throw notFound();
    if (d.kind === "platform")
      throw new AppException(
        PLATFORM_ERROR_CODES.DOMAIN_RESERVED,
        "Your platform address can't be removed.",
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    await this.prisma.$transaction(async (tx) => {
      await tx.storeDomain.delete({ where: { id } });
      if (d.is_primary) {
        const fallback = await tx.storeDomain.findFirst({
          where: { store_id: actor.store_id, status: "active" },
          orderBy: [{ kind: "desc" }, { created_at: "asc" }],
        });
        if (fallback)
          await tx.storeDomain.update({ where: { id: fallback.id }, data: { is_primary: true } });
      }
      await this.record(tx, actor, "domain.removed", id, { hostname: d.hostname });
    });
    if (d.status === "active") await this.provider.detach(d.hostname);
    // Emails stop coming from the domain once no hostname of it is connected.
    const emailDomain = emailDomainFor(d.hostname);
    const others = await this.prisma.storeDomain.findMany({
      where: { store_id: actor.store_id, kind: "custom" },
      select: { hostname: true },
    });
    if (!others.some((o) => emailDomainFor(o.hostname) === emailDomain))
      await this.emailDomains.release(actor.store_id, emailDomain).catch(() => undefined);
  }

  /** Host → active store, for the shared storefront. "www." falls back to the bare domain. */
  async resolve(host: string): Promise<ResolvedStore | null> {
    const h = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
    if (!h || h.length > 253) return null;
    const candidates = h.startsWith("www.") ? [h, h.slice(4)] : [h];
    const d = await this.prisma.storeDomain.findFirst({
      where: { hostname: { in: candidates }, status: "active", store: { status: "active" } },
      include: {
        store: { include: { domains: { where: { is_primary: true, status: "active" } } } },
      },
    });
    if (!d) return null;
    const primary = d.store.domains[0]?.hostname ?? d.hostname;
    return {
      store_id: d.store_id,
      name: d.store.name,
      url: this.originOf(primary),
      coming_soon: d.store.coming_soon,
    };
  }

  /**
   * Handle → active store, for previewing a store that has no domain yet on the shared
   * storefront (`/?store=<handle>`). Suspended stores are never served.
   */
  async resolveHandle(handle: string): Promise<ResolvedStore | null> {
    const h = handle.trim().toLowerCase();
    if (!/^[a-z0-9-]{1,63}$/.test(h)) return null;
    const store = await this.prisma.store.findFirst({
      where: { handle: h, status: "active" },
      include: { domains: { where: { is_primary: true, status: "active" } } },
    });
    if (!store) return null;
    return {
      store_id: store.id,
      name: store.name,
      url: this.primaryUrl(store.domains),
      coming_soon: store.coming_soon,
    };
  }

  /** Store id → active store: single-store installs (STOREFRONT_STORE_ID) need its coming-soon state. */
  async resolveId(id: string): Promise<ResolvedStore | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const store = await this.prisma.store.findFirst({
      where: { id, status: "active" },
      include: { domains: { where: { is_primary: true, status: "active" } } },
    });
    if (!store) return null;
    return {
      store_id: store.id,
      name: store.name,
      url: this.primaryUrl(store.domains),
      coming_soon: store.coming_soon,
    };
  }

  /** `<STOREFRONT_URL>/?store=<handle>` — how a store without a domain is previewed. */
  previewUrl(handle: string, path = "/"): string | null {
    if (!this.env.STOREFRONT_URL) return null;
    const sep = path.includes("?") ? "&" : "?";
    return `${this.env.STOREFRONT_URL}${path}${sep}store=${encodeURIComponent(handle)}`;
  }

  /** Public link to a storefront path: the store's own domain, or the preview address. */
  async storefrontLink(storeId: string, path: string): Promise<string | null> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { domains: { where: { is_primary: true, status: "active" } } },
    });
    if (!store) return null;
    const primary = this.primaryUrl(store.domains);
    return primary ? `${primary}${path}` : this.previewUrl(store.handle, path);
  }

  /** Several links into one store at once (one lookup), in the order of `paths`. */
  async storefrontLinks(storeId: string, paths: string[]): Promise<(string | null)[]> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { domains: { where: { is_primary: true, status: "active" } } },
    });
    if (!store) return paths.map(() => null);
    const primary = this.primaryUrl(store.domains);
    return paths.map((p) => (primary ? `${primary}${p}` : this.previewUrl(store.handle, p)));
  }

  /** For reverse proxies with on-demand TLS (Caddy "ask"): only issue certificates for real store domains. */
  async tlsAllowed(host: string): Promise<boolean> {
    return (await this.resolve(host)) !== null;
  }

  /**
   * Where the theme editor shows the store: its platform address
   * (<handle>.PLATFORM_DOMAIN), the same site as the admin, so the preview's
   * cookie works in the editor's frame in every browser. Otherwise the store's
   * primary address or the shared preview.
   */
  editorUrl(
    domains: { hostname: string; is_primary: boolean; status: string; kind: string }[],
    handle: string,
  ): string | null {
    const platform = domains.find((d) => d.kind === "platform" && d.status === "active");
    if (platform) return this.originOf(platform.hostname);
    return this.primaryUrl(domains) ?? this.previewUrl(handle);
  }

  primaryUrl(domains: { hostname: string; is_primary: boolean; status: string }[]): string | null {
    const p = domains.find((d) => d.is_primary && d.status === "active");
    return p ? this.originOf(p.hostname) : null;
  }

  /**
   * Public origin of a store hostname: always https, except `*.localhost` in development,
   * which is served like STOREFRONT_URL (e.g. http://northwind.shops.localhost:3100).
   */
  originOf(hostname: string): string {
    if ((hostname === "localhost" || hostname.endsWith(".localhost")) && this.env.STOREFRONT_URL) {
      const u = new URL(this.env.STOREFRONT_URL);
      return `${u.protocol}//${hostname}${u.port ? `:${u.port}` : ""}`;
    }
    return `https://${hostname}`;
  }

  private record(
    tx: Parameters<AuditService["recordIn"]>[0],
    actor: DomainActor,
    action: string,
    id: string,
    metadata: Record<string, string>,
  ) {
    return this.audit.recordIn(tx, {
      action,
      resource_type: "store_domain",
      resource_id: id,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      metadata,
      request_id: actor.request_id,
    });
  }
}
