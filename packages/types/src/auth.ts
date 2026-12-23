import type { Permission } from "./permissions.js";

export interface StoreMembershipSummary {
  store_id: string;
  store_name: string;
  /** Subdomain label, e.g. "northwind". */
  store_handle: string;
  store_status: "active" | "suspended";
  /** Storefront address (primary domain), when one is set up. */
  store_url: string | null;
  /**
   * Preview address on the shared storefront (`<STOREFRONT_URL>/?store=<handle>`), for stores
   * without a domain yet. Not a public shop address: the storefront marks it as a preview.
   */
  store_preview_url: string | null;
  /** Where the theme editor previews the store (its platform address when it has one). */
  store_editor_url: string | null;
  role_key: string;
  role_name: string;
  permissions: Permission[];
}

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  /** Operates the whole installation / platform. */
  is_platform_admin: boolean;
  /** False until the person confirms they own the address (link in the welcome email). */
  email_verified: boolean;
  /** Two-factor sign-in (authenticator app) is on. */
  mfa_enabled: boolean;
  /** May create another store from "Your stores". */
  can_create_stores: boolean;
  stores: StoreMembershipSummary[];
}

export interface StoreSummary {
  id: string;
  name: string;
  currency: string;
  locale: string;
  timezone: string;
  contact_email: string | null;
  phone: string | null;
  /** WhatsApp number, digits only with the country code. */
  whatsapp: string | null;
  legal_name: string | null;
  business_country: string | null;
  address: StoreAddress | null;
  unit_system: "metric" | "imperial";
  weight_unit: "kg" | "g" | "lb" | "oz";
  order_prefix: string;
  order_suffix: string;
  /** The store's address on the web (primary domain, else its ShopsYard subdomain). */
  domain: string;
  handle: string;
  has_orders: boolean;
  /** Coming-soon mode (Settings → Coming soon). */
  coming_soon: StoreComingSoon;
}

/** Shoppers see a "coming soon" page instead of the store while `enabled`. */
export interface StoreComingSoon {
  enabled: boolean;
  /** Lets testers past the page; staff see it so they can share it. */
  password: string | null;
  /** Opening date (ISO) for the page's countdown. */
  launch_at: string | null;
}

export interface StoreAddress {
  address1: string;
  address2: string | null;
  city: string;
  region: string | null;
  postal_code: string | null;
  country: string;
}

/** One signed-in browser or device (Your account → Signed-in devices). */
export interface SessionView {
  id: string;
  /** e.g. "Chrome on macOS". */
  device: string;
  ip: string | null;
  created_at: string;
  last_seen_at: string;
  current: boolean;
}

/** Login answer when the password was right but an authenticator code is still needed. */
export interface MfaChallenge {
  mfa_required: true;
  /** Short-lived (5 minutes); send with the code to POST /auth/login/mfa. */
  mfa_token: string;
}

export interface MfaSetup {
  /** Base32 secret, for typing into the app by hand. */
  secret: string;
  /** otpauth:// URL, shown as a QR code. */
  otpauth_url: string;
}

/** A DNS record to add so the email provider can verify a store's sending domain. */
export interface EmailDomainRecord {
  type: string;
  /** Host name as the DNS provider wants it ("resend._domainkey", "send"). */
  name: string;
  value: string;
  priority?: number | null;
  /** not_started | pending | verified | failed */
  status: string;
}

/**
 * Settings → Email: sending store emails from the store's own address. Possible once the
 * domain of the store email is verified with DNS records; until then emails come from the
 * platform's address with the store's name, and replies go to the store email.
 */
export interface EmailDomainView {
  /** The store email (Settings → General), or null when none is saved. */
  contact_email: string | null;
  /** Its domain ("fajrfashion.com"). */
  domain: string | null;
  /**
   * none: nothing started · not_started / pending: records added, waiting · verified ·
   * failed: the provider couldn't find the records · unavailable: see `reason`.
   */
  status: "none" | "not_started" | "pending" | "verified" | "failed" | "unavailable";
  /** Why it can't be used: free mailbox (gmail.com…), no store email, email not set up. */
  reason: string | null;
  records: EmailDomainRecord[];
  /** What customers see as the sender right now: "Fajr Fashion <orders@fajrfashion.com>". */
  sending_from: string | null;
  checked_at: string | null;
}
