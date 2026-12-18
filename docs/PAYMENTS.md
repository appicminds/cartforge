# Payments (Next 5)

How a ShopsYard store gets paid, with Pakistan in mind. Stripe does not onboard Pakistani
businesses, so Pakistani stores use the local options below.

## The options

| Method                                            | Customers pay with                                     | Confirmation                                          | Fees / contract                        | Status in ShopsYard              |
| ------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------- | -------------------------------- |
| **Wallet / Raast transfer** (Settings → Payments) | JazzCash, Easypaisa, any bank app via Raast ID or IBAN | Merchant clicks **Mark as paid** on the order         | None (no gateway)                      | ✅ Ready                         |
| Bank transfer, cash on delivery                   | Bank transfer, cash                                    | Merchant marks paid                                   | None                                   | ✅ Ready                         |
| **Safepay** (Settings → Payments)                 | Cards, wallets, Raast                                  | Signed redirect (automatic)                           | Safepay merchant agreement             | Beta: verify in Safepay sandbox  |
| **JazzCash** (Settings → Payments)                | JazzCash wallet, cards                                 | Signed return + IPN (automatic)                       | JazzCash merchant account              | Beta: verify in JazzCash sandbox |
| **Easypaisa** (Settings → Payments)               | Easypaisa wallet, cards                                | Server-side status inquiry (automatic with API login) | Easypay merchant account               | Beta: verify in Easypay sandbox  |
| **Stripe** (Settings → Payments)                  | Cards, Apple Pay, Google Pay                           | Signed webhook + session check (automatic)            | Stripe account (not for PK businesses) | ✅ Ready                         |

"Beta" means the adapter is built to the provider's published integration guide and covered by
tests that simulate the provider, but it hasn't been run against that provider's real sandbox yet.
Do one test payment in **test mode** with your sandbox credentials before switching to live.

## Setting up

All payment options are on **Settings → Payments**: online gateways at the top, manual methods
(bank transfer, wallet/Raast transfer, cash on delivery) below. JazzCash, Easypaisa, Safepay and
the wallet/Raast transfer only work for stores that sell in PKR; the page says so for other
currencies. Checkout also needs at least one shipping method (Settings → Checkout) for physical
products.

1. **Settings → Payments → Manual payment methods → JazzCash, Easypaisa or Raast transfer** works
   immediately for stores that sell in PKR (it's switched off for other currencies): enter any of
   your JazzCash number, Easypaisa number, Raast ID or IBAN, plus the account title. Customers see
   exactly where to send the money, with the order number as reference. When it arrives, open the
   order and click **Mark as paid** (add the transaction ID as the reference). The customer gets a
   "Payment received" email unless you untick **Email the customer** in that dialog.
   Customers can also **upload a payment screenshot** (and a transaction ID) on their order page,
   for bank transfer and wallet/Raast transfer orders that are still unpaid: up to 3 per order,
   JPEG/PNG/WebP up to 8 MB. The store's contact email gets a "Payment screenshot" email, the
   screenshot shows on the order (**Payment screenshots**) and in the timeline, and staff click
   **Mark as paid** once the money is in. Screenshots are re-encoded (no EXIF/GPS) and stored under
   `private/` in storage: the public file route refuses them and only signed-in staff with order
   access can view them (`GET /orders/:id/payment-proofs/:proofId`). On S3 or Vercel Blob, keep
   the bucket private or rely on the random file name: those drivers still create the object at a
   URL that is never shown to anyone.
2. **Settings → Payments → Connect** a gateway:
   - Choose **Test (sandbox)** first and enter the sandbox credentials from the provider.
   - Copy the **notification (webhook / IPN) URL** and **return URL** shown in the dialog into the
     provider's merchant portal, so payments are confirmed even if the customer closes the tab.
   - Tick **Offer … at checkout** and place a test order on your storefront.
   - When it works, switch the mode to **Live** and enter the live credentials.

| Provider  | Credentials                                                                                                    | Register in their portal                                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Safepay   | API key, secret key                                                                                            | Return URL                                                                                                                                                  |
| JazzCash  | Merchant ID, password, integrity salt                                                                          | Return URL; IPN URL (notification URL)                                                                                                                      |
| Easypaisa | Store ID, 16-character hash key; optional account number + API username/password                               | Post-back URL (return URL)                                                                                                                                  |
| Stripe    | Secret key (`sk_test_…` / `sk_live_…`), webhook signing secret (`whsec_…`), publishable key (`pk_…`, optional) | Webhook endpoint (notification URL), events `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled` and `checkout.session.*` |

**Stripe on your own page:** with the publishable key saved, Stripe shows up in the checkout's
Payment step as separate choices:

- **Credit / debit card**: name on card, card number, expiry and security code right in the
  step, drawn by Stripe in the theme's colors and font. "Pay now" places the order and pays it on
  the same page; a 3D Secure check opens as a pop-up. A declined card can be retried on the same
  order (no second order), or paid later from the order page.
- **Apple Pay** and **Google Pay**: listed only on devices that have them. Their own button
  replaces "Place order". Apple Pay needs your shop's domain added in the Stripe Dashboard
  (Settings → Payment method domains).

Card details go straight from the browser to Stripe and never reach ShopsYard. "Pay now" from the
order page uses `/checkout/pay/…`, with Stripe's Payment Element. Without the publishable key,
customers are sent to Stripe's hosted checkout page as before. Either way the webhook endpoint
needs the events listed above.

Without the Easypaisa API login, ShopsYard can't confirm Easypaisa payments by itself (Easypay's
final redirect isn't signed): the order shows "Confirm this payment in the Easypay merchant portal"
and you mark it paid by hand.

## How it works

1. The customer chooses an online method and places the order. Stock is taken and the order is
   saved with a **pending** payment.
2. The storefront asks the API to start a payment and sends the customer to the provider (a
   redirect, or an automatically submitted form for JazzCash/Easypaisa). **Pay now** on the order
   page starts a fresh attempt if the first one fails.
3. The provider confirms in one or both ways:
   - **Return:** the customer comes back to `/checkout/return/<provider>`. The storefront passes
     what the provider sent to the API, which verifies it (signature, or asking the provider).
   - **Notification:** the provider calls the webhook/IPN URL directly. The API checks the
     signature.
4. The API records each verified message once (`payment_events`, append-only). It marks the order
   paid only if the amount and currency match the order. Otherwise it leaves a warning on the
   timeline.

Refunds on Stripe-paid orders go back to the card automatically. For the Pakistani gateways,
refunds are recorded in ShopsYard and the money is returned from the provider's portal.

**Security:**

- Provider credentials are encrypted with `APP_ENCRYPTION_KEY`. They are never shown again, never
  logged, and only the store owner and administrators can change them.
- Messages that fail verification are rejected and logged.
- No card or wallet data passes through ShopsYard.

## Before going live (per store)

- [ ] One successful test-mode payment, refund (Stripe) and failed payment per provider
- [ ] Notification/IPN URL registered with the provider
- [ ] Live credentials entered, mode set to **Live**
- [ ] `EMAIL_PROVIDER` configured so customers get their order and payment emails
