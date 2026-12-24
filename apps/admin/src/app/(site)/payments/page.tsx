import type { Metadata } from "next";
import { FeaturePage } from "@/components/site/feature/feature-page";
import { PaymentsMock, DeckShot } from "@/components/site/feature/mockups";
import { RegionalPayments } from "@/components/site/regional-payments";
import { PAYMENTS } from "@/lib/site/features";

export const metadata: Metadata = {
  title: PAYMENTS.meta.title,
  description: PAYMENTS.meta.description,
  alternates: { canonical: "/payments" },
};

export default function Page() {
  return (
    <FeaturePage
      data={PAYMENTS}
      mockup={<PaymentsMock />}
      deckVisual={
        <DeckShot
          src="/site/shots/order-detail.webp"
          width={1400}
          height={1364}
          alt="An order in the ShopsYard admin showing its payment status and timeline."
        />
      }
    >
      <RegionalPayments />
    </FeaturePage>
  );
}
