import type { Metadata } from "next";
import { FeaturePage } from "@/components/site/feature/feature-page";
import { DiscountMock, SaleMock } from "@/components/site/feature/mockups";
import { MARKETING } from "@/lib/site/features";

export const metadata: Metadata = {
  title: MARKETING.meta.title,
  description: MARKETING.meta.description,
  alternates: { canonical: "/marketing" },
};

export default function Page() {
  return <FeaturePage data={MARKETING} mockup={<DiscountMock />} deckVisual={<SaleMock />} />;
}
