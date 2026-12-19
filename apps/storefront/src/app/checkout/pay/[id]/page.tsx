import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AutoPost } from "@/components/checkout/auto-post";
import { StripePayment } from "@/components/checkout/stripe-payment";
import { storefront } from "@/lib/api";
import { commerce } from "@/lib/commerce";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = {
  title: "Payment",
  robots: { index: false, follow: false },
  // The address carries the order's private key: never send it to the payment page.
  referrer: "no-referrer",
};

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Pays the order: on this page (Stripe with a publishable key), or by handing the shopper
 * over to the provider's own page (Next 5).
 */
export default async function PayPage({ params, searchParams }: Props) {
  const { id } = await params;
  const raw = (await searchParams).key;
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (!key) notFound();
  const r = await commerce.startPayment(id, key);
  const orderUrl = `/orders/${id}?key=${encodeURIComponent(key)}`;

  const embedded = r.ok ? r.data.embedded : undefined;
  if (embedded) {
    const store = await storefront.store();
    const amount = formatMoney(embedded.amount_minor, embedded.currency, store.locale);
    return (
      <div className="sf-container max-w-xl py-12 sm:py-16">
        <h1 className="text-3xl">Payment</h1>
        <p className="mt-2 text-muted">
          Total to pay: <strong className="text-[var(--sf-text)]">{amount}</strong>
        </p>
        <StripePayment
          publishableKey={embedded.publishable_key}
          clientSecret={embedded.client_secret}
          returnUrl={embedded.return_url}
          amountLabel={amount}
          email={embedded.email}
          wallets={embedded.wallets}
        />
        <p className="mt-6 text-center text-sm">
          <Link href={orderUrl} className="text-muted underline underline-offset-2">
            Pay later from my order page
          </Link>
        </p>
      </div>
    );
  }
  if (r.ok && r.data.method === "GET") redirect(r.data.url);

  return (
    <div className="sf-container max-w-xl py-16">
      {r.ok ? (
        <>
          <h1 className="text-3xl">Taking you to payment…</h1>
          <p className="mt-2 text-muted">
            You&apos;ll pay on the provider&apos;s secure page, then come back here.
          </p>
          <AutoPost url={r.data.url} fields={r.data.fields} label="Continue to payment" />
        </>
      ) : r.status === 404 ? (
        notFound()
      ) : (
        <>
          <h1 className="text-3xl">We couldn&apos;t start the payment</h1>
          <p className="mt-2 text-muted" role="alert">
            {r.message}
          </p>
          <p className="mt-2 text-muted">
            Your order is saved. You can try again from your order page.
          </p>
          <Link href={orderUrl} className="sf-button mt-6">
            Go to my order
          </Link>
        </>
      )}
    </div>
  );
}
