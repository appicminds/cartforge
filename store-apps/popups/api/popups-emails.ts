import { renderEmail, type EmailBrand } from "@cartforge/server-kit/mail/layout";

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

/** "10% off", "PKR 500 off", "free shipping": what the code gives, for emails. */
export function offerLabel(
  offer: { type: string; value: number },
  money: (minor: number) => string,
): string | null {
  if (offer.type === "percent") return `${offer.value}% off`;
  if (offer.type === "fixed") return `${money(offer.value)} off`;
  if (offer.type === "free_shipping") return "free shipping";
  return null;
}

/** Double opt-in: one button that confirms the address. Sent before any code. */
export function confirmEmail(
  brand: EmailBrand,
  d: { storeName: string; link: string; offer: string | null },
): Rendered {
  return {
    subject: `Confirm your email for ${d.storeName}`.slice(0, 200),
    ...renderEmail({
      brand,
      preheader: d.offer ? `Confirm to get your ${d.offer} code.` : "One click to confirm.",
      heading: "Confirm your email",
      paragraphs: [
        d.offer
          ? `Tap the button to confirm your email and we'll show your code for ${d.offer}.`
          : `Tap the button to confirm you'd like emails from ${d.storeName}.`,
      ],
      button: { label: "Confirm my email", url: d.link },
      footer: `You're getting this because this address was entered on ${d.storeName}'s website. If it wasn't you, ignore this email and you won't hear from us.`,
    }),
  };
}

/** Right after signup (or confirming): the code, if the form gives one. */
export function welcomeEmail(
  brand: EmailBrand,
  d: {
    storeName: string;
    firstName: string | null;
    offer: string | null;
    code: string | null;
    ends: string | null;
    minimum: string | null;
    shop: string | null;
  },
): Rendered {
  const hi = d.firstName ? `Hi ${d.firstName}, thanks` : "Thanks";
  const terms = [
    d.ends && `Use it once at checkout before ${d.ends}.`,
    d.minimum && `On orders of ${d.minimum} or more.`,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    subject: (d.code && d.offer
      ? `Your ${d.offer} code from ${d.storeName}`
      : `Welcome to ${d.storeName}`
    ).slice(0, 200),
    ...renderEmail({
      brand,
      preheader: d.code ? `Your code: ${d.code}` : `You're on the list.`,
      heading: d.code ? `Here's your ${d.offer}` : "You're on the list",
      paragraphs: [
        `${hi} for joining ${d.storeName}. You'll hear about new arrivals and members-only offers first.`,
      ],
      ...(d.code && { note: { title: "Your code", body: terms ? `${d.code}\n${terms}` : d.code } }),
      ...(d.shop && { button: { label: "Start shopping", url: d.shop } }),
      footer: `You're getting this because you signed up on ${d.storeName}'s website.`,
    }),
  };
}
