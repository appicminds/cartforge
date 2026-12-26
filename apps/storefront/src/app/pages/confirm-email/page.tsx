import type { Metadata } from "next";
import { storefront } from "@/lib/api";
import { ConfirmEmail } from "@/components/popups/confirm-email";

export const metadata: Metadata = {
  title: "Confirm your email",
  robots: { index: false, follow: false, nocache: true },
};

type Props = { searchParams: Promise<{ token?: string }> };

/** The link in the confirm email (double opt-in). Asks first, so link scanners confirm no one. */
export default async function ConfirmEmailPage({ searchParams }: Props) {
  const [{ token }, store] = await Promise.all([searchParams, storefront.store()]);
  return (
    <div className="sf-container max-w-md py-16 text-center md:py-24">
      <ConfirmEmail token={typeof token === "string" ? token : ""} storeName={store.name} />
    </div>
  );
}
