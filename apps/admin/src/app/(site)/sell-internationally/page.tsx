import type { Metadata } from "next";
import { FeaturePage } from "@/components/site/feature/feature-page";
import { MarketsMock, DeckShot } from "@/components/site/feature/mockups";
import { SELL_INTERNATIONALLY } from "@/lib/site/features";

export const metadata: Metadata = {
  title: SELL_INTERNATIONALLY.meta.title,
  description: SELL_INTERNATIONALLY.meta.description,
  alternates: { canonical: "/sell-internationally" },
};

export default function Page() {
  return (
    <FeaturePage
      data={SELL_INTERNATIONALLY}
      mockup={<MarketsMock />}
      deckVisual={
        <DeckShot
          src="/site/shots/markets.webp"
          width={2000}
          height={1250}
          alt="Markets in the ShopsYard admin, each with its own currency and countries."
        />
      }
    />
  );
}
