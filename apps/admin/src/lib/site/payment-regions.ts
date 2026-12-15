/**
 * Payments marketing by visitor region (docs/PAYMENTS-MARKETS-PLAN.md). Only methods
 * ShopsYard supports today: check docs/PAYMENTS.md before adding one.
 */
export type PayRegion = "pk" | "gulf" | "global";

export interface PayMethod {
  name: string;
  text: string;
  icon: "wallet" | "card" | "cash" | "receipt" | "bank" | "refund";
}

export interface PayRegionContent {
  tab: string;
  title: string;
  text: string;
  methods: PayMethod[];
  /** "Pay, upload a screenshot, you confirm": shown where transfers are common. */
  transferSteps: boolean;
  note: string;
}

export const PAY_REGION_ORDER: PayRegion[] = ["pk", "gulf", "global"];

export const PAY_REGIONS: Record<PayRegion, PayRegionContent> = {
  pk: {
    tab: "Pakistan",
    title: "Get paid the way Pakistan pays",
    text: "JazzCash, Easypaisa, cash on delivery, or a simple transfer with a screenshot. Every rupee goes straight to your own account, with 0% ShopsYard fees.",
    methods: [
      {
        name: "JazzCash",
        icon: "wallet",
        text: "Connect your JazzCash merchant account. Customers pay by wallet or card on JazzCash's secure page and the order is marked paid automatically.",
      },
      {
        name: "Easypaisa",
        icon: "wallet",
        text: "Connect your Easypay merchant account for wallet and card payments, confirmed automatically.",
      },
      {
        name: "Cash on delivery",
        icon: "cash",
        text: "Let shoppers pay at the door. Mark the order paid when your courier settles the cash.",
      },
      {
        name: "Transfer + screenshot",
        icon: "receipt",
        text: "No merchant account yet? Show your JazzCash or Easypaisa number, Raast ID or IBAN at checkout. Customers send the money and upload a screenshot.",
      },
      {
        name: "Safepay",
        icon: "card",
        text: "Cards, wallets and Raast through one hosted Safepay checkout.",
      },
    ],
    transferSteps: true,
    note: "JazzCash, Easypaisa, Safepay and wallet transfers are for stores selling in PKR. Stripe doesn't open accounts for businesses in Pakistan.",
  },
  gulf: {
    tab: "UAE & Gulf",
    title: "Smooth Stripe checkout for the Gulf",
    text: "Cards, Apple Pay and Google Pay through Stripe in AED, SAR or any currency you sell in, plus cash on delivery for shoppers who prefer it.",
    methods: [
      {
        name: "Stripe cards",
        icon: "card",
        text: "Visa, Mastercard and Amex on Stripe's secure checkout. Orders are marked paid automatically.",
      },
      {
        name: "Apple Pay & Google Pay",
        icon: "wallet",
        text: "Shown automatically on Stripe checkout to shoppers who have them set up.",
      },
      {
        name: "Refunds from the order",
        icon: "refund",
        text: "Refund in full or in part from the order page. The money goes back to the card.",
      },
      {
        name: "Cash on delivery",
        icon: "cash",
        text: "Offer COD next to cards and confirm the order when your courier collects.",
      },
      {
        name: "Bank transfer + screenshot",
        icon: "bank",
        text: "Show your bank details at checkout. Customers transfer, upload a screenshot, and you confirm.",
      },
    ],
    transferSteps: false,
    note: "Stripe opens accounts for businesses registered in the UAE. Selling from Saudi Arabia, Qatar, Kuwait, Bahrain or Oman? Start with cash on delivery and bank transfer while we add local gateways.",
  },
  global: {
    tab: "Everywhere else",
    title: "Cards, wallets and the methods your shoppers trust",
    text: "Stripe for cards, Apple Pay and Google Pay wherever Stripe supports your business, plus bank transfer and cash on delivery anywhere you ship.",
    methods: [
      {
        name: "Stripe",
        icon: "card",
        text: "Cards, Apple Pay and Google Pay on Stripe's secure checkout, with automatic refunds.",
      },
      {
        name: "Bank transfer + screenshot",
        icon: "bank",
        text: "Show your bank details at checkout. Customers transfer, upload a screenshot, and you confirm.",
      },
      {
        name: "Cash on delivery",
        icon: "cash",
        text: "Collect at the door and mark the order paid when the cash arrives.",
      },
    ],
    transferSteps: false,
    note: "ShopsYard takes 0% of every sale. You pay only your provider's own fees.",
  },
};

/** The steps of a transfer with a screenshot, in the merchant's words. */
export const TRANSFER_STEPS = [
  "Your wallet or bank details show at checkout.",
  "The customer pays and uploads a screenshot on their order page.",
  "You get an email, check your wallet and click Mark as paid.",
  "Their order page shows the payment as received.",
];

const GULF_ZONES = new Set([
  "Asia/Dubai",
  "Asia/Muscat",
  "Asia/Riyadh",
  "Asia/Qatar",
  "Asia/Bahrain",
  "Asia/Kuwait",
]);
const GULF_COUNTRIES = new Set(["AE", "SA", "QA", "KW", "BH", "OM"]);

/**
 * Guesses the visitor's region from the browser alone (time zone, then language
 * region): no IP lookup and nothing sent anywhere.
 */
export function guessPayRegion(
  timeZone: string | undefined,
  languages: readonly string[],
): PayRegion {
  if (timeZone === "Asia/Karachi") return "pk";
  if (timeZone && GULF_ZONES.has(timeZone)) return "gulf";
  for (const l of languages) {
    const region = l.split("-")[1]?.toUpperCase();
    if (region === "PK") return "pk";
    if (region && GULF_COUNTRIES.has(region)) return "gulf";
  }
  return "global";
}
