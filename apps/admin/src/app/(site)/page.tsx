import { Faq } from "@/components/site/faq";
import { FinalCta } from "@/components/site/final-cta";
import { AdminTour } from "@/components/site/home/admin-tour";
import { Catalog } from "@/components/site/home/catalog";
import { Editions } from "@/components/site/home/editions";
import { HomeHero } from "@/components/site/home/hero";
import { NativeApps } from "@/components/site/home/native-apps";
import { OrderTimeline } from "@/components/site/home/order-timeline";
import { Pillars } from "@/components/site/home/pillars";
import { SellBento } from "@/components/site/home/sell-bento";
import { RegionalPayments } from "@/components/site/regional-payments";
import { Stages } from "@/components/site/home/stages";
import { ThemesGallery } from "@/components/site/home/themes-gallery";
import { Eyebrow } from "@/components/site/ui";
import { HOME_FAQ } from "@/lib/site/home";

export default function Home() {
  return (
    <>
      <HomeHero />
      <Pillars />
      <Editions />

      {/* ── The ShopsYard admin ── */}
      <section id="admin" aria-labelledby="admin-title" className="bg-ink text-fg-inverse">
        <div className="container-x flex flex-col items-center gap-12 py-20 sm:py-28">
          <div className="flex max-w-[970px] flex-col items-center gap-4 text-center">
            <Eyebrow>The ShopsYard admin</Eyebrow>
            <h2 id="admin-title" className="display-section">
              Everything in one beautiful place
            </h2>
            <p className="max-w-[680px] text-lg leading-[1.5] text-fg-inverse-muted sm:text-xl">
              Design your store, add products, ship orders and sell abroad, without switching tools.
            </p>
          </div>
          <AdminTour />
        </div>
      </section>

      <SellBento />
      <RegionalPayments />
      <Catalog />
      <NativeApps />
      <ThemesGallery />
      <Stages />
      <OrderTimeline />
      <Faq
        eyebrow="ShopsYard FAQ"
        title="Common questions about ShopsYard"
        text="Everything you should know about launching on ShopsYard Cloud, built-in features, and owning your data."
        items={HOME_FAQ}
        layout="stacked"
      />
      <FinalCta
        eyebrow="Build fast on ShopsYard"
        title={["Your store", "could be live today"]}
        text="Create your store in minutes. Add products, pick a theme and share your link."
        steps={[
          { title: "Pick a free theme", href: "/#themes" },
          { title: "Add products & local payments", href: "/sell-online" },
          { title: "Publish & share your store link", href: "/store-builder" },
        ]}
      />
    </>
  );
}
