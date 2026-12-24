# Public website

The public website: what ShopsYard is, pricing, and the way in ("Start for free"). It lives in
the admin app as its own route group, `apps/admin/src/app/(site)`, with its own layout, fonts and
stylesheet (`site.css`); the admin is in `(app)`. Components are in
`apps/admin/src/components/site`, content in `apps/admin/src/lib/site`, pictures in
`apps/admin/public/site`. It deploys with the admin, at the same address.
Inspired by the structure of the big commerce platforms' sites, with ShopsYard's own
identity, words and pictures. The layout follows the ShopsYard Figma file (home, six feature
pages and pricing). Phases 1 and 2 are live; phase 3 is planned below.

## Message

The home page opens with "Make it. Sell it. Grow it." and shows the Cloud pricing tables (the same
`PricingPlans` cards as `/pricing`, with a one-line link to the self-hosted license) right after the
three pillars. The self-hosted offer is explained in full on
`/self-hosted` and in the self-hosted band on `/pricing` (`/pricing#self-hosted`).

Two ways to run ShopsYard, presented everywhere side by side:

|         | ShopsYard Cloud                  | ShopsYard Self-hosted                                 |
| ------- | -------------------------------- | ----------------------------------------------------- |
| Payment | Subscription (monthly or yearly) | One-time license                                      |
| Hosting | We host, secure and update it    | The customer's own server                             |
| Control | Managed for them                 | Full control over infrastructure, data and deployment |

## Pages

| Path                                                                                                       | What's there                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                                                                                        | Hero; three pillars; pricing tables; admin tour; selling bento (payments, discounts, markets); catalog; built-in tools (Reviews app, add-ons, CSV); themes; stages; order timeline; FAQ; final sign-up |
| `/store-builder`, `/sell-online`, `/payments`, `/sell-internationally`, `/marketing`, `/run-your-business` | One template (`components/site/feature`): hero with an admin mockup, proof metrics, feature grid, tabs with a screenshot and a "built in" list, two options, FAQ, final sign-up                        |
| `/pricing`                                                                                                 | Cloud plans with a yearly/monthly switch, "included on every plan", comparison table (`#compare`), self-hosted license (`#self-hosted`), FAQ                                                           |
| `/self-hosted`                                                                                             | The one-time license in full                                                                                                                                                                           |
| `/legal/terms`, `/legal/privacy`, `/legal/acceptable-use`                                                  | Plain-language **drafts**: have them reviewed by a lawyer and add the company's legal name and contact details before launch                                                                           |
| `/sitemap.xml`, `/robots.txt`, `/opengraph-image`                                                          | Search and sharing                                                                                                                                                                                     |

The header shows the Features menu (one entry per feature page, plus Self-hosted), Templates
(`/store-builder#templates`), Themes (`/#themes`) and Pricing.

## How it connects to the app

- "Start for free" forms are plain `GET` forms to `/signup?email=…`; the sign-up page fills the
  email in (only if it looks like an email). "Log in" goes to `/login`.
- `/` is the website except during a store or theme preview (see `apps/admin/next.config.ts`
  and DEPLOY-VERCEL §5f).

## Content

- **Payments by region**: `lib/site/payment-regions.ts` and `components/site/regional-payments.tsx`
  (homepage `#local-payments` and `/payments`). Tabs for Pakistan, UAE & Gulf and Everywhere
  else, preselected from the visitor's time zone. Only list methods ShopsYard supports; the plan
  for new gateways is [PAYMENTS-MARKETS-PLAN.md](PAYMENTS-MARKETS-PLAN.md).
- **Plans**: `lib/site/plans.ts` (USD prices, features, comparison table, FAQ). `FREE_PLANS = true`
  shows every plan as $0 ("free for now"); set it to `false` when billing starts. The site
  doesn't use the word "beta" for the platform; only the PKR gateways are labelled beta.
- **Navigation and editions**: `lib/site/site.ts` (`FEATURES`, `NAV_LINKS`, `EDITIONS`).
- **Feature pages**: `lib/site/features.ts`, one object per page. Their hero pictures are drawn
  in code (`components/site/feature/mockups.tsx`) like the Figma frames; the deck pictures are the
  screenshots below.
- **Home FAQ**: `lib/site/home.ts`.
- **Self-hosted license**: `LICENSE` and `EDITION_COMPARISON` in `lib/site/plans.ts`. The price
  ($499) and terms (one installation, 12 months of updates) are **placeholders**: set the real
  ones. "Get a license" goes to `NEXT_PUBLIC_LICENSE_URL` (e.g. a checkout link from your
  licensing or payment provider); until it's set it leads to the self-hosted page.
- **Legal text**: `lib/site/legal.ts`.
- **Screenshots**: `public/site/shots/*.webp` are real screens of the "Noor Studio" demo store (Noor
  theme with its sample products, sample orders, discounts, a sale and markets), taken at
  double resolution (1400–2400 px wide). Theme pictures in `public/site/themes/`
  come from `OUT_DIR=apps/admin/public/site/themes SCALE=2 node scripts/theme-thumbnails.mjs`.
- **Photographs**: `public/site/photos/` (`hero-studio.webp` on the home hero,
  `crafted-heritage.webp` in the store builder mockup) come from the Figma design. Confirm their
  license before launch, or swap in your own.
- **Illustrations**: `public/site/art/` (cloud and server art, the globe), exported from Figma.
- No invented proof: no merchant logos, testimonials, ratings or usage numbers until real ones
  exist. Every feature claim must match what the product does today. Where the Figma copy
  promised more (ratings, "23 currencies", uptime figures, subscriptions and bundles, themes that
  don't exist), the site says what's true instead.

## Design

Ink (`#111214`) and white bands, ShopsYard ember (`#c2410c`) for actions, Bricolage Grotesque
for headings (display sizes up to 128 px) and Inter for text (self-hosted by `next/font`).
Tokens are in `site.css`. Motion: sections fade up as they scroll into view (CSS
scroll-driven animations, where supported) and UI cards float gently; both are off for
visitors who prefer reduced motion.

## Tests

Admin e2e `site.spec.ts` and `site-mobile.spec.ts`: home, Features menu, every feature page,
pricing switch and self-hosted band, legal pages, sitemap and robots, accessibility (axe, WCAG
2.1 AA) and phone width.

## Next phases

2. ~~A page per feature~~ (done). Still to do: a Themes page with live demo stores, and a
   Changelog (the Figma footer links to one).
3. Blog, About and Contact, analytics, launch checklist (domain, legal review, final prices).
