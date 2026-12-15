# Payments by market: plan

What ShopsYard offers merchants in each target market, how the marketing site shows it, and
which gateways to build next. First markets: **Pakistan** and the **UAE / Gulf**; **Africa** is
researched here for later. Status as of December 2026. How the existing methods work:
[PAYMENTS.md](PAYMENTS.md).

## Rule for the marketing site

The site only names payment methods that ShopsYard supports today (see "No invented proof" in
[MARKETING-SITE.md](MARKETING-SITE.md)). A gateway on this plan appears on the site only after
its adapter ships. Region content lives in `apps/admin/src/lib/site/payment-regions.ts`.

## How the site picks a region

The "Payments where you sell" band (homepage `#local-payments`, and on `/payments`) has three
tabs: **Pakistan**, **UAE & Gulf**, **Everywhere else**.

- On the first visit it guesses from the browser alone: time zone `Asia/Karachi` → Pakistan;
  `Asia/Dubai`, `Asia/Muscat`, `Asia/Riyadh`, `Asia/Qatar`, `Asia/Bahrain`, `Asia/Kuwait` →
  Gulf; otherwise the language region (`en-PK`, `ar-AE`…); otherwise Everywhere else. No IP
  lookup, no cookie, nothing sent anywhere.
- A tab the visitor clicks is remembered in `localStorage` (`sy-pay-region`).
- The page is static and first renders "Everywhere else", then switches after loading.
- Why not IP-based: Caddy on the server has no GeoIP, and on the platform domain every `/api/*`
  request goes to the API. Putting Cloudflare in front of Caddy would add a `CF-IPCountry`
  header that the API could expose. It's optional, and the time-zone guess is right for most
  visitors.

## Pakistan

| Method                                 | Status              | Notes                                                                     |
| -------------------------------------- | ------------------- | ------------------------------------------------------------------------- |
| JazzCash (merchant account)            | Built               | Signed return + IPN. Needs a sandbox test with real credentials.          |
| Easypaisa / Easypay (merchant account) | Built               | Automatic with the API login; otherwise confirmed by hand.                |
| Safepay (cards, wallets, Raast)        | Built               | Needs a sandbox test with real credentials.                               |
| Wallet / Raast / bank transfer         | Live                | Customer sees the details at checkout.                                    |
| **Payment screenshot upload**          | **Live (Dec 2026)** | Customer uploads proof on the order page; store emailed; staff mark paid. |
| Cash on delivery                       | Live                |                                                                           |
| Stripe                                 | Not possible        | Stripe doesn't onboard businesses registered in Pakistan.                 |

Next for Pakistan:

1. **Run one real sandbox payment each for JazzCash, Easypaisa and Safepay** (needs merchant
   sandbox credentials). Until then the admin keeps its "Beta" note next to them. The marketing
   site no longer shows that label.
2. Show the customer an email or SMS when staff mark a transfer paid. Today, only the order page
   changes.
3. Later: COD with courier settlement (TCS, Leopards, PostEx) so COD orders are marked paid when
   the courier remits.

## UAE and the Gulf

| Country      | Cards / Apple Pay today                                | Local schemes merchants need            |
| ------------ | ------------------------------------------------------ | --------------------------------------- |
| UAE          | **Stripe** (UAE-registered businesses)                 | Cards, Apple Pay; COD common            |
| Saudi Arabia | No direct Stripe account for Saudi businesses (verify) | **mada**, Apple Pay, STC Pay            |
| Kuwait       | No direct Stripe account (verify)                      | **KNET**                                |
| Bahrain      | No direct Stripe account (verify)                      | **Benefit**                             |
| Qatar, Oman  | No direct Stripe account (verify)                      | Cards (NAPS / OmanNet debit), Apple Pay |

Cash on delivery, bank transfer and screenshots work in every Gulf country today.

**Verify before relying on it:** Stripe's country list at stripe.com/global. It couldn't be
fetched from the build environment, and third-party lists disagree on the Gulf. The site says
only that "Stripe opens accounts for businesses registered in the UAE".

Next for the Gulf:

1. **Tap Payments adapter** (recommended first): licensed in Saudi Arabia and across the GCC,
   with mada, Apple Pay, STC Pay, KNET, Benefit and cards through one integration. This opens
   Saudi Arabia, Kuwait, Bahrain, Qatar and Oman. Then change the Gulf note on the site.
2. Alternative or second option for Saudi Arabia: **Moyasar** (mada, Apple Pay, STC Pay, cards).
   PayTabs covers the GCC too.
3. Later: buy-now-pay-later (Tabby, Tamara), which Gulf shoppers expect for larger baskets.

## Africa (research, nothing built yet)

| Region / country                                   | Gateway to use                           | Why                                                            |
| -------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------- |
| Nigeria, Ghana, South Africa, Kenya, Côte d'Ivoire | **Paystack**                             | Strong API and developer experience; cards, bank, mobile money |
| 30+ countries (Cameroon, Tanzania, Uganda…)        | **Flutterwave**                          | Broadest single integration across Africa                      |
| Kenya / East Africa                                | **M-Pesa** (Safaricom Daraja, STK push)  | Mobile money is how Kenya pays; low fees direct                |
| South Africa                                       | PayFast, Ozow (instant EFT), Peach, Yoco | Local favourites                                               |
| Egypt, Morocco                                     | To research (e.g. Paymob, Fawry; CMI)    | Not covered by this research                                   |

Recommended order: **Paystack** first (four big markets, one API), then **M-Pesa Daraja** for
Kenya, then **Flutterwave** for the rest. Fees in the sources conflict, so check each provider's
pricing page before any marketing copy mentions fees.

When the first African gateway ships:

- add an `africa` region in `payment-regions.ts`, with time zones such as `Africa/Lagos`,
  `Africa/Accra`, `Africa/Nairobi` and `Africa/Johannesburg`, and the language regions NG, GH,
  KE and ZA;
- add a tab "Africa" with only the shipped methods.

## Adding a gateway (engineering checklist)

1. Provider info in `packages/types/src/payments.ts`: currencies, credential fields, refunds.
2. Adapter in `apps/api/src/commerce/payments/providers/`: start a payment, verify the return,
   verify the webhook signature, and refunds where the provider supports them. Register it in
   `registry.ts`.
3. Tests that simulate the provider (see `test/payment-hub.e2e.test.ts`), then one real sandbox
   payment, refund and failure.
4. [PAYMENTS.md](PAYMENTS.md) table and set-up steps.
5. Marketing: the region entry in `payment-regions.ts`, the `/payments` FAQ, plan features in
   `lib/site/plans.ts`.

## Order of work

1. Pakistan: sandbox-verify JazzCash, Easypaisa and Safepay; notify customers when a transfer is
   marked paid.
2. Gulf: Tap Payments adapter (mada, KNET, Benefit, Apple Pay), then update the Gulf copy.
3. Africa: Paystack adapter and an Africa region on the site; then M-Pesa; then Flutterwave.
4. Optional: Cloudflare in front of the server for IP-based country detection.

## Sources

- Tap Payments, Saudi Arabia: https://www.tap.company/en-sa
- Tap Payments mada gateway certification: https://www.zawya.com/en/press-release/companies-news/tap-payments-secures-payment-gateway-certification-with-saudi-payments-575139
- Moyasar: https://moyasar.com/en/ and https://moyasar.com/en/solutions/e-commerce-stores/
- Saudi gateways overview: https://www.cmarix.com/blog/best-payment-gateways-in-saudi-arabia/
- Stripe Connect countries: https://docs.stripe.com/connect/accounts
- Stripe alternatives by country: https://dodopayments.com/blogs/stripe-supported-countries-alternatives
- African gateways, 2026: https://stuff.africa/best-payment-apis-africa/ ,
  https://ngwaspenn.com/best-payment-gateways-startups-africa/ ,
  https://dratech.org/m-pesa-vs-flutterwave-vs-paystack/ ,
  https://deepcodeinnovations.com/blog/best-payment-gateways-for-east-african-businesses-2026/
- Payment gateway picker (South Africa options): https://idreamsofttech.com/tools/payment-gateway-picker
