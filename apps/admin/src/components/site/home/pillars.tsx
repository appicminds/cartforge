import { CreditCard, Layers, TrendingUp } from "lucide-react";
import { Chip, Eyebrow, IconBadge, Opt, Row } from "../ui";

/** "Section — One Platform Pillars": the statement and three pillars with mini UI. */
export function Pillars() {
  return (
    <section aria-labelledby="pillars-title" className="band-rise bg-ink-soft text-fg-inverse">
      <div className="container-x flex flex-col gap-14 py-20 sm:py-[104px]">
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow>One platform, endless control</Eyebrow>
          <h2 id="pillars-title" className="display-section">
            <span className="block">One place for your store.</span>
            <span className="mt-1.5 flex flex-wrap justify-center gap-x-7">
              <span className="text-white/55">Your payments.</span>
              <span className="text-white/35">Every order in between.</span>
            </span>
          </h2>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          <Pillar
            icon={Layers}
            step="01 · Design"
            title="Design your store"
            text="Choose a free theme and tailor every section in a visual drag-and-drop editor."
          >
            <div className="flex h-[136px] flex-col gap-2 rounded-[var(--radius-md)] bg-paper px-4 py-3.5 text-fg">
              {[
                ["Hero slideshow", "Active"],
                ["Featured abayas", "Grid · 4"],
                ["Customer reviews", "Live"],
              ].map(([name, state]) => (
                <Row key={name} className="bg-paper-2 py-[7px]">
                  <span className="text-sm leading-5">{name}</span>
                  <span className="text-xs font-medium leading-4 text-ember">{state}</span>
                </Row>
              ))}
            </div>
          </Pillar>
          <Pillar
            icon={CreditCard}
            step="02 · Sell"
            title="Sell with trusted pay"
            text="Fast checkout with Stripe cards, local wallets, bank transfer & COD."
          >
            <div className="flex h-[136px] flex-col gap-2.5 rounded-[var(--radius-md)] bg-paper px-4 py-3.5 text-fg">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold leading-5">Express Checkout</span>
                <Chip className="px-2 py-[3px]">Auto-matched</Chip>
              </div>
              <div className="flex flex-wrap gap-2">
                <Opt active>Cards</Opt>
                <Opt soft>Wallets</Opt>
                <Opt soft>Bank</Opt>
                <Opt soft>COD</Opt>
              </div>
            </div>
          </Pillar>
          <Pillar
            icon={TrendingUp}
            step="03 · Grow"
            title="Grow without limits"
            text="Discounts, scheduled sales, multi-currency markets, and a built-in blog."
          >
            <div className="flex h-[136px] flex-col justify-center gap-2.5 rounded-[var(--radius-md)] bg-ember-soft px-4 py-3.5 text-fg">
              <div className="flex items-center justify-between gap-2 leading-5">
                <span className="text-sm">Code EID20 · Scheduled</span>
                <span className="text-[15px] font-semibold text-ember">−20%</span>
              </div>
              <Row className="bg-paper px-3">
                <span className="text-sm leading-5">4 Active Markets</span>
                <span className="text-xs font-medium leading-4 text-fg-muted">
                  USD · GBP · EUR · AED
                </span>
              </Row>
            </div>
          </Pillar>
        </div>
      </div>
    </section>
  );
}

function Pillar({
  icon,
  step,
  title,
  text,
  children,
}: {
  icon: typeof Layers;
  step: string;
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <article className="flex min-h-[360px] flex-col justify-between gap-6 rounded-[var(--radius-lg)] border border-line-dark bg-ink-2 p-7">
      <div className="flex flex-col gap-2.5">
        <IconBadge icon={icon} />
        <Eyebrow>{step}</Eyebrow>
        <h3 className="heading-md">{title}</h3>
        <p className="text-base leading-[25px] text-fg-inverse-muted">{text}</p>
      </div>
      {children}
    </article>
  );
}
