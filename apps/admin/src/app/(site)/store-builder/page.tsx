import type { Metadata } from "next";
import { FeaturePage } from "@/components/site/feature/feature-page";
import { ThemeEditorMock, DeckShot } from "@/components/site/feature/mockups";
import { STORE_BUILDER } from "@/lib/site/features";

export const metadata: Metadata = {
  title: STORE_BUILDER.meta.title,
  description: STORE_BUILDER.meta.description,
  alternates: { canonical: "/store-builder" },
};

export default function Page() {
  return (
    <FeaturePage
      data={STORE_BUILDER}
      mockup={<ThemeEditorMock />}
      deckVisual={
        <DeckShot
          src="/site/shots/editor.webp"
          width={2400}
          height={1350}
          alt="The theme editor with the section list, a live preview and section settings."
        />
      }
    />
  );
}
