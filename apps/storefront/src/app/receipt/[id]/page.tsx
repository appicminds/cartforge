import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { commerce } from "@/lib/commerce";

export const metadata: Metadata = {
  title: "Your receipt",
  robots: { index: false, follow: false, nocache: true },
};

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * A receipt link from a shop's register (POS-2, sent by WhatsApp, email or text). The
 * register makes the link before the sale reaches the server, so it may arrive here first:
 * then it says so instead of failing.
 */
export default async function ReceiptPage({ params, searchParams }: Props) {
  const { id } = await params;
  const raw = (await searchParams).key;
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (!key || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = await commerce.receipt(id, key);
  if (r.ok) redirect(`/orders/${r.data.order_id}?key=${encodeURIComponent(key)}`);
  return (
    <main className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">Your receipt isn&apos;t online yet</h1>
      <p className="text-sm opacity-80">
        The shop&apos;s register sends it when it&apos;s connected. Please try this link again in a
        little while.
      </p>
    </main>
  );
}
