"use client";

import {
  ConfirmEmail as PopupsConfirmEmail,
  SignupForms as PopupsSignupForms,
} from "@shopsyard-app/popups/storefront";
import { confirmSignup, loadSignupForms, signUp, signupFormEvent } from "@/app/actions/popups";

/** The Popups app's storefront parts (store-apps/popups), wired to this app's server actions. */
const actions = { loadSignupForms, signUp, signupFormEvent };

export function SignupForms(p: { lang: string; storeName: string }) {
  return <PopupsSignupForms {...p} actions={actions} />;
}

export function ConfirmEmail(p: { token: string; storeName: string }) {
  return <PopupsConfirmEmail {...p} confirmSignup={confirmSignup} />;
}
