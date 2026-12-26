import { createPrivateKey, createSign, type KeyObject } from "node:crypto";
import { isIP } from "node:net";
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { DomainCheckView, DomainConnectView } from "@cartforge/types";
import { API_ENV, type ApiEnv } from "../config/env";
import { DNS_RESOLVER, type DnsResolver } from "./domain-provider";

/**
 * Domain Connect (https://www.domainconnect.org): the merchant's DNS provider adds our records
 * after they sign in there and approve, so they never type a record. Each provider runs only
 * templates it has accepted: ours are in infrastructure/domain-connect/ (docs/DOMAIN-CONNECT.md).
 */
export const DOMAIN_CONNECT_PROVIDER_ID = "shopsyard.com";
export type DomainConnectService = "website" | "email" | "website-email";

export const DOMAIN_CONNECT_HTTP = Symbol("DOMAIN_CONNECT_HTTP");
/** GET returning parsed JSON, or null for anything but a 200. */
export type DomainConnectHttp = (url: string) => Promise<unknown>;

export const systemDomainConnectHttp: DomainConnectHttp = async (url) => {
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(6_000),
  });
  if (res.status !== 200) return null;
  return res.json();
};

interface ProviderSettings {
  name: string;
  syncUx: string;
  api: string;
}

/**
 * The provider's endpoints come from the merchant's own DNS (a TXT record), so only a public
 * https hostname is ever fetched: never an IP address, a single-label or an internal name.
 */
function publicHttpsBase(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.port || url.username || url.search || url.hash) return null;
  if (isIP(host.replace(/^\[|\]$/g, "")) || !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|corp)$/.test(host)) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** DNS providers recognised by their nameservers, and where their DNS settings are. */
const DNS_HOSTS: { match: RegExp; name: string; url: (zone: string) => string }[] = [
  {
    match: /\.domaincontrol\.com$/,
    name: "GoDaddy",
    url: (z) => `https://dcc.godaddy.com/control/dnsmanagement?domainName=${z}`,
  },
  {
    match: /\.ns\.cloudflare\.com$/,
    name: "Cloudflare",
    url: () => "https://dash.cloudflare.com/?to=/:account/:zone/dns",
  },
  {
    match: /\.registrar-servers\.com$/,
    name: "Namecheap",
    url: (z) => `https://ap.www.namecheap.com/Domains/DomainControlPanel/${z}/advancedns`,
  },
  {
    match: /\.(dns-parking\.com|hostinger\.com)$/,
    name: "Hostinger",
    url: (z) => `https://hpanel.hostinger.com/domain/${z}/dns`,
  },
  {
    match: /\.(ui-dns\.(com|de|org|biz)|ionos\.com)$/,
    name: "IONOS",
    url: () => "https://my.ionos.com/domains",
  },
  {
    match: /\.(googledomains\.com|squarespacedns\.com)$/,
    name: "Squarespace",
    url: (z) => `https://account.squarespace.com/domains/managed/${z}/dns/dns-settings`,
  },
  {
    match: /\.awsdns-[\w-]+\.(com|net|org|co\.uk)$/,
    name: "Amazon Route 53",
    url: () => "https://console.aws.amazon.com/route53/v2/hostedzones",
  },
  { match: /\.name\.com$/, name: "Name.com", url: () => "https://www.name.com/account/domain" },
  { match: /\.porkbun\.com$/, name: "Porkbun", url: () => "https://porkbun.com/account/domains" },
  { match: /\.wixdns\.net$/, name: "Wix", url: () => "https://manage.wix.com/account/domains" },
  {
    match: /\.vercel-dns\.com$/,
    name: "Vercel",
    url: () => "https://vercel.com/dashboard/domains",
  },
  {
    match: /\.digitalocean\.com$/,
    name: "DigitalOcean",
    url: () => "https://cloud.digitalocean.com/networking/domains",
  },
  {
    match: /\.(dnsowl\.com|namesilo\.com)$/,
    name: "NameSilo",
    url: () => "https://www.namesilo.com/account_domains.php",
  },
];

/** Registrars offered when a domain isn't registered yet. */
const BUY_AT = (zone: string) => [
  { name: "GoDaddy", url: `https://www.godaddy.com/domainsearch/find?domainToCheck=${zone}` },
  {
    name: "Namecheap",
    url: `https://www.namecheap.com/domains/registration/results/?domain=${zone}`,
  },
];

@Injectable()
export class DomainConnect {
  private readonly log = new Logger("DomainConnect");
  private key: KeyObject | null | undefined;

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(DNS_RESOLVER) private readonly dns: DnsResolver,
    @Inject(DOMAIN_CONNECT_HTTP) private readonly http: DomainConnectHttp,
  ) {}

  /** The signing key; without one, one-click setup is off (providers require signed requests). */
  private signingKey(): KeyObject | null {
    if (this.key !== undefined) return this.key;
    const raw = this.env.DOMAIN_CONNECT_PRIVATE_KEY?.trim();
    this.key = null;
    if (!raw) return null;
    try {
      this.key = raw.includes("BEGIN")
        ? createPrivateKey(raw.replace(/\\n/g, "\n"))
        : createPrivateKey({ key: Buffer.from(raw, "base64"), format: "der", type: "pkcs8" });
    } catch (err) {
      this.log.error(`DOMAIN_CONNECT_PRIVATE_KEY can't be read: ${(err as Error).message}`);
    }
    return this.key;
  }

  /** Who runs a zone's DNS, from its nameservers; registered: false when it has none at all. */
  async nameservers(
    zone: string,
  ): Promise<{ registered: boolean | null; name: string | null; url: string | null }> {
    if (!this.dns.resolveNs) return { registered: null, name: null, url: null };
    try {
      const ns = (await this.dns.resolveNs(zone)).map((n) => n.toLowerCase().replace(/\.$/, ""));
      const host = DNS_HOSTS.find((h) => ns.some((n) => h.match.test(n)));
      return { registered: true, name: host?.name ?? null, url: host?.url(zone) ?? null };
    } catch (err) {
      const code = (err as { code?: string }).code;
      return { registered: code === "ENOTFOUND" ? false : null, name: null, url: null };
    }
  }

  /** Before connecting: is it registered, by whom, and where to buy it if not. */
  async check(hostname: string, zone: string): Promise<DomainCheckView> {
    const ns = await this.nameservers(zone);
    return {
      hostname,
      registered: ns.registered,
      managed_by: ns.name,
      buy: ns.registered === false ? BUY_AT(zone) : [],
    };
  }

  get enabled(): boolean {
    return Boolean(this.signingKey() && this.env.PLATFORM_DOMAIN);
  }

  /** The DNS provider of a zone, if it offers Domain Connect at all. */
  private async settings(zone: string): Promise<ProviderSettings | null> {
    const txt = await this.dns.resolveTxt(`_domainconnect.${zone}`).catch(() => []);
    const base = publicHttpsBase(txt[0]?.join(""));
    if (!base) return null;
    const body = (await this.http(`${base}/v2/${zone}/settings`).catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object") return null;
    const syncUx = publicHttpsBase(body.urlSyncUX);
    const api = publicHttpsBase(body.urlAPI);
    const name = [body.providerDisplayName, body.providerName].find(
      (v): v is string => typeof v === "string" && v.trim().length > 0,
    );
    if (!syncUx || !api) return null;
    return { name: (name ?? "your DNS provider").trim().slice(0, 60), syncUx, api };
  }

  private async supports(s: ProviderSettings, service: DomainConnectService): Promise<boolean> {
    const url = `${s.api}/v2/domainTemplates/providers/${DOMAIN_CONNECT_PROVIDER_ID}/services/${service}`;
    return (await this.http(url).catch(() => null)) !== null;
  }

  /**
   * The provider's approval page for a template, signed: providers check the signature against
   * the public key in DNS, so nobody else can send a merchant there with our name on it.
   */
  async link(input: {
    zone: string;
    /** Templates in order of preference, each with its variables: the first the provider has. */
    options: {
      service: DomainConnectService;
      params: Record<string, string>;
      /** The template's record groups to apply (`groupId`); all of them when left out. */
      groups?: string[];
    }[];
    redirectUri: string;
    state: string;
  }): Promise<DomainConnectView> {
    const none = { available: false, provider: null, url: null, covers_email: false };
    const key = this.signingKey();
    if (!key || !this.env.PLATFORM_DOMAIN || input.options.length === 0) return none;
    const s = await this.settings(input.zone);
    if (!s) return none;
    let chosen: (typeof input.options)[number] | null = null;
    for (const option of input.options) {
      if (await this.supports(s, option.service)) {
        chosen = option;
        break;
      }
    }
    if (!chosen) return { ...none, provider: s.name };
    const query = new URLSearchParams({
      domain: input.zone,
      ...chosen.params,
      ...(chosen.groups?.length && { groupId: chosen.groups.join(",") }),
      redirect_uri: input.redirectUri,
      state: input.state,
    }).toString();
    const sig = createSign("RSA-SHA256").update(query).sign(key, "base64");
    const url =
      `${s.syncUx}/v2/domainTemplates/providers/${DOMAIN_CONNECT_PROVIDER_ID}/services/${chosen.service}/apply?` +
      `${query}&sig=${encodeURIComponent(sig)}&key=${encodeURIComponent(this.env.DOMAIN_CONNECT_KEY_HOST)}`;
    return {
      available: true,
      provider: s.name,
      url,
      covers_email: chosen.service !== "website",
    };
  }
}
