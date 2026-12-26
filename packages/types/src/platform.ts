/** Editions, sign-up, domains and platform administration (P1). */

export const PLATFORM_ERROR_CODES = {
  SIGNUP_DISABLED: "SIGNUP_DISABLED",
  EMAIL_TAKEN: "EMAIL_TAKEN",
  HANDLE_TAKEN: "HANDLE_TAKEN",
  STORE_CREATION_DISABLED: "STORE_CREATION_DISABLED",
  DOMAIN_TAKEN: "DOMAIN_TAKEN",
  DOMAIN_NOT_FOUND: "DOMAIN_NOT_FOUND",
  DOMAIN_NOT_VERIFIED: "DOMAIN_NOT_VERIFIED",
  DOMAIN_RESERVED: "DOMAIN_RESERVED",
  PLATFORM_ADMIN_REQUIRED: "PLATFORM_ADMIN_REQUIRED",
  PRICE_RATE_REQUIRED: "PRICE_RATE_REQUIRED",
  SAME_STORE: "SAME_STORE",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  STORE_HAS_ORDERS: "STORE_HAS_ORDERS",
} as const;

/** Result of changing a store's currency (platform admin). */
export interface StoreCurrencyResult {
  store_id: string;
  from: string;
  to: string;
  /** Variants and shipping methods whose amounts were re-stored. */
  variants: number;
  shipping_methods: number;
  /** Amounts that had fractions the new currency can't hold, rounded to the nearest unit. */
  rounded: number;
  /** Open carts emptied (they were priced in the old currency). */
  carts_cleared: number;
}

export type Edition = "saas" | "self_hosted";

/** Public: tells the admin UI what to offer (sign-up link, subdomain hints). */
export interface PlatformConfig {
  edition: Edition;
  signup_enabled: boolean;
  /** "myshops.com" → stores live at <handle>.myshops.com. */
  platform_domain: string | null;
  /**
   * How account emails are delivered: "sent" (email provider configured), "logged"
   * (development: links are printed in the API log) or "off" (nothing is sent).
   */
  email: "sent" | "logged" | "off";
}

export interface StoreDomainView {
  id: string;
  hostname: string;
  kind: "platform" | "custom";
  status: "pending" | "active";
  is_primary: boolean;
  verified_at: string | null;
  created_at: string;
  last_error: string | null;
  /**
   * DNS records the merchant must create (custom domains): the website's, then, when the
   * store email is on this domain, the ones that let store emails come from it.
   */
  dns: {
    type: "TXT" | "CNAME" | "A" | "MX";
    /** Full name ("send.brand.com"). */
    name: string;
    /** The name as most DNS providers want it, without the domain: "send", "@", "www". */
    host: string;
    /** website: the store's address · dkim / sending / dmarc: store emails. */
    group: "website" | "dkim" | "sending" | "dmarc";
    value: string;
    /** MX records only. */
    priority?: number | null;
    purpose: string;
    /** Email records: what the email service last found (pending, verified, failed…). */
    status?: string | null;
    /** Not needed for it to work; skip it if the domain already has one. */
    optional?: boolean;
    /**
     * Website records of a domain being set up: what DNS answers for the name right now
     * (empty: nothing). Absent when it wasn't looked up.
     */
    current?: string[];
    /** Already right: nothing to add or change for this record. */
    ok?: boolean;
  }[];
  /** Store emails and this domain (custom domains, when email sending is set up). */
  email?: StoreDomainEmail | null;
}

export interface StoreDomainEmail {
  /**
   * As EmailDomainView's, or other_email: the store email (Settings → General) is on
   * another domain, so emails can't come from this one.
   */
  status:
    | "none"
    | "not_started"
    | "pending"
    | "verified"
    | "failed"
    | "unavailable"
    | "other_email";
  /** What customers see as the sender right now. */
  sending_from: string | null;
  /** What to do next, or why it can't be used. */
  note: string | null;
}

export interface CreatedStore {
  store_id: string;
  name: string;
  handle: string;
  url: string | null;
}

export interface PlatformStoreRow {
  id: string;
  name: string;
  handle: string;
  status: "active" | "suspended";
  plan: string;
  currency: string;
  owner_email: string | null;
  primary_domain: string | null;
  product_count: number;
  order_count: number;
  created_at: string;
  suspended_at: string | null;
  suspension_reason: string | null;
}

/** Public store lookup used by the shared storefront (host → store). */
export interface ResolvedStore {
  store_id: string;
  name: string;
  /** https://<primary domain>, used for canonical links and sitemaps. */
  url: string | null;
  /** Coming-soon mode: shoppers without an access pass see the coming-soon page. */
  coming_soon?: boolean;
}

/** One batch of a platform admin product transfer (POST /platform/stores/:id/transfer-products). */
export interface StoreTransferResult {
  from: { id: string; name: string; currency: string };
  to: { id: string; name: string; currency: string };
  mode: "move" | "copy";
  /** Products handled in this batch. */
  done: { title: string; result: "copied" | "already_there" }[];
  failed: { title: string; message: string }[];
  /** Products still to do; call again until 0. */
  remaining: number;
}

/** One-click DNS setup (Domain Connect) for a custom domain, when its DNS provider offers it. */
export interface DomainConnectView {
  /** True when the provider can add the records: then open `url`. */
  available: boolean;
  /** The DNS provider's name, e.g. "GoDaddy" (also when it doesn't support ShopsYard yet). */
  provider: string | null;
  /** The provider's page where the merchant signs in and approves the records. */
  url: string | null;
  /** Whether the email records are added too, not only the website's. */
  covers_email: boolean;
  /** Who runs the domain's DNS, from its nameservers ("GoDaddy"), when we recognise them. */
  managed_by?: string | null;
  /** Where to sign in and change the records at that provider. */
  dns_url?: string | null;
}

/** Before connecting: is the domain registered, and where could it be bought if not. */
export interface DomainCheckView {
  hostname: string;
  /** false: nobody owns it yet (no nameservers); null: couldn't tell. */
  registered: boolean | null;
  managed_by: string | null;
  /** Registrars that sell it, when it isn't registered. */
  buy: { name: string; url: string }[];
}
