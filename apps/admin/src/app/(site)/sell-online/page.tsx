import type { Metadata } from "next";
import { FeaturePage } from "@/components/site/feature/feature-page";
import { ProductMock, DeckShot } from "@/components/site/feature/mockups";
import { SELL_ONLINE } from "@/lib/site/features";

export const metadata: Metadata = {
  title: SELL_ONLINE.meta.title,
  description: SELL_ONLINE.meta.description,
  alternates: { canonical: "/sell-online" },
};

export default function Page() {
  return (
    <FeaturePage
      data={SELL_ONLINE}
      mockup={<ProductMock />}
      deckVisual={
        <DeckShot
          src="/site/shots/product.webp"
          width={2000}
          height={1250}
          alt="A product in the ShopsYard admin with its variants, pricing and stock."
        />
      }
    />
  );
}
