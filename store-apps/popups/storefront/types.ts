import type { StorefrontSignupForms, StorefrontSignupResult } from "@cartforge/types";

export type SignupAnswer =
  | { ok: true; result: StorefrontSignupResult }
  | { ok: false; message: string; fields?: Record<string, string> };

export interface SignupInput {
  email: string;
  first_name?: string;
  phone?: string;
  birthday?: string;
  consent?: boolean;
  /** The hidden field only bots fill. */
  website?: string;
  elapsed_ms: number;
  page: string;
}

/**
 * What the forms need from the storefront app: its server actions, which call the API
 * with the store, the shopper's IP and country, and their customer token
 * (apps/storefront/src/app/actions/popups.ts).
 */
export interface PopupsActions {
  /** The forms that are on, for this shopper (null when none or on error). */
  loadSignupForms(): Promise<StorefrontSignupForms | null>;
  /** A form was seen or closed. */
  signupFormEvent(formId: string, event: "view" | "close"): Promise<void>;
  /** Sign up through a form. */
  signUp(formId: string, input: SignupInput): Promise<SignupAnswer>;
}

/** The confirm-email page's action: the link's token, confirmed. */
export type ConfirmSignup = (token: string) => Promise<StorefrontSignupResult | null>;
