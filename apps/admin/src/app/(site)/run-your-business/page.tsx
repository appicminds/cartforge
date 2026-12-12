import type { Metadata } from "next";
import { FeaturePage } from "@/components/site/feature/feature-page";
import { OrdersMock, DeckShot } from "@/components/site/feature/mockups";
import { RUN_YOUR_BUSINESS } from "@/lib/site/features";

export const metadata: Metadata = {
  title: RUN_YOUR_BUSINESS.meta.title,
  description: RUN_YOUR_BUSINESS.meta.description,
  alternates: { canonical: "/run-your-business" },
};

export default function Page() {
  return (
    <FeaturePage
      data={RUN_YOUR_BUSINESS}
      mockup={<OrdersMock />}
      deckVisual={
        <DeckShot
          src="/site/shots/orders.webp"
          width={2000}
          height={1250}
          alt="The orders list in the ShopsYard admin with To ship and Awaiting payment views."
        />
      }
    />
  );
}
