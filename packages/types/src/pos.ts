/** Point of Sale (docs/POS.md). Amounts are integer minor units of the store currency. */

/** Registers authenticate with this header (never cookies). */
export const POS_DEVICE_HEADER = "X-Pos-Device-Token";

export type PosTenderKind = "cash" | "card" | "wallet";

export interface PosWalletDetails {
  account_title?: string;
  jazzcash?: string;
  easypaisa?: string;
  raast_id?: string;
  iban?: string;
}

export const POS_ERROR_CODES = {
  REGISTER_NOT_FOUND: "POS_REGISTER_NOT_FOUND",
  REGISTER_CODE_TAKEN: "POS_REGISTER_CODE_TAKEN",
  /** The location is archived or isn't in this store. */
  REGISTER_LOCATION_INVALID: "POS_REGISTER_LOCATION_INVALID",
  PAIRING_CODE_INVALID: "POS_PAIRING_CODE_INVALID",
  /** Missing, unknown or revoked device token, or the register/store is no longer active. */
  DEVICE_UNAUTHORIZED: "POS_DEVICE_UNAUTHORIZED",
  STAFF_NOT_MEMBER: "POS_STAFF_NOT_MEMBER",
  FLAG_NOT_FOUND: "POS_FLAG_NOT_FOUND",
} as const;

// ───────────── Admin ─────────────

export interface PosRegisterSummary {
  id: string;
  name: string;
  code: string;
  location: { id: string; name: string };
  receipt_header: string | null;
  receipt_footer: string | null;
  tenders: PosTenderKind[];
  wallet_details: PosWalletDetails;
  default_float_minor: number;
  /** Manual discount (basis points of the sale) allowed without a manager's PIN. */
  max_discount_bps: number;
  auto_print: boolean;
  status: "active" | "archived";
  /** Paired devices that haven't been revoked. */
  devices: PosDeviceSummary[];
  created_at: string;
}

export interface PosDeviceSummary {
  id: string;
  label: string;
  /** Receipt numbers from this device start with it ("C1-2"). */
  receipt_prefix: string;
  app_version: string | null;
  paired_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

/** Shown once in the admin; only its hash is stored. */
export interface PosPairingCode {
  code: string;
  expires_at: string;
}

/** A void or an approval at a register, for managers (POS-2). */
export interface PosActivity {
  id: string;
  action: "void_sale" | "discount_approved" | "return_approved";
  register: { id: string; name: string } | null;
  staff: string | null;
  approved_by: string | null;
  reason: string | null;
  amount_minor: number | null;
  receipt_number: string | null;
  items: number | null;
  occurred_at: string;
}

export interface PosStaffRow {
  user_id: string;
  name: string;
  email: string;
  role_name: string;
  /** The member's role allows selling at a register. */
  can_sell: boolean;
  has_pin: boolean;
  pin_set_at: string | null;
  /** Empty = every register. */
  register_ids: string[];
  locked: boolean;
}

export type PosFlagKind =
  | "negative_stock"
  | "price_changed"
  | "total_mismatch"
  | "unknown_item"
  /** A return was larger than what was left on the sale (two registers, offline). */
  | "return_over_limit"
  /** A discount was used more times than its limit (registers were offline). */
  | "discount_over_limit";

export interface PosFlag {
  id: string;
  kind: PosFlagKind;
  message: string;
  details: Record<string, unknown>;
  order: { id: string; number: string; receipt_number: string | null } | null;
  register: { id: string; name: string } | null;
  created_at: string;
  resolved_at: string | null;
}

// ───────────── Device ─────────────

/** A customer as the register shows it. */
export interface PosCustomer {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  orders_count: number;
}

export interface PosStaffAccess {
  /** The staff member's user id. */
  id: string;
  name: string;
  /** "pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>", checked on the device. */
  pin_hash: string;
  can_discount: boolean;
  can_cash_drawer: boolean;
  /** May take returns and give money back (pos.refund). */
  can_refund: boolean;
  /** May approve with their PIN what others can't do alone (pos.manage). */
  can_approve: boolean;
}

/** A store discount the register applies itself (same rules as online checkout). */
export interface PosDiscount {
  id: string;
  title: string;
  /** null = automatic; otherwise applies once the code is entered at the till. */
  code: string | null;
  kind: "order" | "products" | "bxgy" | "shipping";
  value_type: "percent" | "fixed";
  /** percent: basis points; fixed: minor units of the store currency. */
  value: number;
  target: { all: boolean; product_ids: string[]; collection_ids: string[] };
  min_subtotal_minor: number | null;
  min_quantity: number | null;
  buy?: {
    quantity: number;
    target: { all: boolean; product_ids: string[]; collection_ids: string[] };
    get_quantity: number;
    max_uses: number | null;
  };
  combines: boolean;
  /** The register stops applying it after this time, even offline. */
  ends_at: string | null;
}

export interface PosBootstrap {
  device: { id: string; label: string; receipt_prefix: string };
  register: {
    id: string;
    name: string;
    code: string;
    tenders: PosTenderKind[];
    wallet_details: PosWalletDetails;
    receipt_header: string | null;
    receipt_footer: string | null;
    default_float_minor: number;
    max_discount_bps: number;
    auto_print: boolean;
  };
  location: { id: string; name: string; address: Record<string, string> | null };
  store: {
    id: string;
    name: string;
    currency: string;
    locale: string;
    timezone: string;
    /** For printed receipts; null without a logo in the live theme. */
    logo_url: string | null;
    /**
     * Receipt link with __ID__ (the sale's register id) and __KEY__ to fill in; null when the
     * store has no public address yet.
     */
    receipt_url: string | null;
  };
  tax: { rate_bps: number; label: string; prices_include_tax: boolean };
  staff: PosStaffAccess[];
  /** Live automatic discounts and codes (POS-2). */
  discounts: PosDiscount[];
  /** For the product tabs on the register. */
  collections: { id: string; title: string }[];
  server_time: string;
}

export interface PosCatalogItem {
  variant_id: string;
  product_id: string;
  product_title: string;
  /** "" for products without options. */
  variant_title: string;
  /** e.g. [{option: "Size", value: "M"}] — for picking a variant. */
  option_values: { option: string; value: string }[];
  /** For collection tabs and collection discounts. */
  collection_ids: string[];
  sku: string | null;
  barcode: string | null;
  price_minor: number;
  image_url: string | null;
  tracked: boolean;
  /** Sell when out of stock. */
  continue_selling: boolean;
  /** At the register's location; null when not tracked. */
  available: number | null;
}

export interface PosCatalog {
  items: PosCatalogItem[];
  /** Variants no longer for sale since `since`. */
  removed: string[];
  /** true when `items` is the whole catalog (replace, don't merge). */
  full: boolean;
  /** Pass back as `since` next time. */
  server_time: string;
}

export interface PosPairResult {
  token: string;
  bootstrap: PosBootstrap;
}

/** A past sale found by receipt or order number, for a return (POS-2). */
export interface PosOrderLookup {
  order_id: string;
  /** The register's id for the sale (null for online orders). */
  client_id: string | null;
  number: string;
  receipt_number: string | null;
  placed_at: string;
  currency: string;
  total_minor: number;
  refunded_minor: number;
  prices_include_tax: boolean;
  lines: {
    variant_id: string | null;
    product_title: string;
    variant_title: string;
    quantity: number;
    /** Already returned or refunded. */
    returned: number;
    unit_price_minor: number;
    discount_minor: number;
    tax_minor: number;
  }[];
  /** How it was paid (POS tenders, or the online method). */
  paid_with: { kind: PosTenderKind | "online"; amount_minor: number; label: string }[];
}

export interface PosSyncEventResult {
  client_id: string;
  type:
    | "shift_open"
    | "sale"
    | "cash_movement"
    | "shift_close"
    | "return"
    | "audit"
    | "receipt_send";
  /** "ok" stored now; "duplicate" stored before (safe to drop); "rejected" not stored (see error; a return waiting for its sale is retried). */
  status: "ok" | "duplicate" | "rejected";
  order_number?: string;
  error?: string;
}

export interface PosSyncResult {
  results: PosSyncEventResult[];
}

/** Settings → SMS. Credentials are never sent back, only whether they're saved. */
export interface SmsSettingsView {
  provider: "twilio" | "log";
  sender: string;
  enabled: boolean;
  has_credentials: boolean;
}
