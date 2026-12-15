import { Faq } from "@/components/site/faq";
import { FinalCta } from "@/components/site/final-cta";
import { ButtonLink, EyebrowPill } from "@/components/site/ui";
import type { FeaturePageData } from "@/lib/site/features";
import { BrowserFrame } from "./admin-shell";
import { DeckTabs } from "./deck-tabs";

const EMBER_TEXT = "text-[#f07036]";

/**
 * The feature page template from Figma ("Feature Page 1–6"): hero with a product
 * mockup, proof metrics, a feature grid, the sandstone deck (tabs + screenshot +
 * built-in list), the two-option deck, FAQ and the final call to action.
 */
export function FeaturePage({
  data,
  mockup,
  deckVisual,
  children,
}: {
  data: FeaturePageData;
  /** The big product picture under the hero text. */
  mockup: React.ReactNode;
  /** What fills the browser frame in the sandstone deck. */
  deckVisual: React.ReactNode;
  /** Extra band after the proof metrics (e.g. payments by region). */
  children?: React.ReactNode;
}) {
  const { hero, metrics, grid, deck, options, faq, cta } = data;
  return (
    <>
      {/* Hero */}
      <section
        aria-labelledby="feature-title"
        className="relative isolate overflow-hidden bg-ink text-fg-inverse"
      >
        <div
          aria-hidden
          className="absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(45% 40% at 0% 28%, rgb(194 65 12 / 0.32), transparent 72%), radial-gradient(35% 30% at 100% 6%, rgb(251 122 60 / 0.08), transparent 70%), linear-gradient(180deg, transparent 60%, #0c0c0c 100%)",
          }}
        />
        <div className="container-x flex flex-col items-center gap-14 pb-16 pt-16 sm:pt-20 lg:pb-[88px]">
          <div className="flex max-w-[900px] flex-col items-center gap-6 text-center">
            <EyebrowPill>{hero.pill}</EyebrowPill>
            <h1 id="feature-title" className="display-feature">
              {hero.title[0]}
              <br />
              {hero.title[1]}
              <span className="text-ember-bright">{hero.title[2]}</span>
            </h1>
            <p className="max-w-[680px] text-lg leading-[1.5] text-[#c4c4ca] sm:text-xl sm:leading-[30px]">
              {hero.lede}
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <ButtonLink href={hero.primary.href}>{hero.primary.label}</ButtonLink>
              <ButtonLink href={hero.secondary.href} variant="glass">
                {hero.secondary.label}
              </ButtonLink>
            </div>
            <ul className="flex flex-wrap justify-center gap-x-2 text-[13px] leading-5 text-fg-inverse-muted">
              {hero.proof.map((p, i) => (
                <li key={p} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden>·</span>}
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div className="w-full">{mockup}</div>
        </div>
      </section>

      {/* Proof metrics */}
      <section aria-labelledby="metrics-title" className="bg-[#0c0c0c] text-white">
        <div className="container-x flex flex-col gap-8 pb-[112px] pt-14">
          <div className="flex flex-col gap-3">
            <p className={`text-xs font-bold uppercase tracking-[0.06em] ${EMBER_TEXT}`}>
              {metrics.eyebrow}
            </p>
            <h2 id="metrics-title" className="heading-xl">
              {metrics.title}
            </h2>
          </div>
          <ul className="grid gap-5 md:grid-cols-3">
            {metrics.items.map((m) => (
              <li
                key={m.title}
                className="flex flex-col gap-2.5 rounded-[18px] border border-[#303030] bg-[#161616] p-[26px]"
              >
                <p className={`font-display text-[42px] font-bold leading-[46px] ${EMBER_TEXT}`}>
                  {m.value}
                </p>
                <h3 className="font-display text-xl font-bold leading-[26px]">{m.title}</h3>
                <p className="text-sm leading-[21px] text-[#adaba6]">{m.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {children}

      {/* Feature grid */}
      <section
        id={grid.id}
        aria-labelledby="grid-title"
        className="band-rise scroll-mt-20 bg-[#f7f5f1] text-fg"
      >
        <div className="container-x flex flex-col gap-12 pb-[120px] pt-16 sm:pt-[88px]">
          <div className="flex flex-col gap-3">
            <p className="text-xs font-bold uppercase tracking-[0.06em] text-ember">
              {grid.eyebrow}
            </p>
            <h2 id="grid-title" className="heading-xl text-[#0c0c0c]">
              {grid.title}
            </h2>
            <p className="text-[17px] leading-[26px] text-[#5c5957]">{grid.text}</p>
          </div>
          <ul className="grid gap-x-11 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 lg:[&>li:nth-child(n+4)]:border-t lg:[&>li:nth-child(n+4)]:border-[#e0ded9] lg:[&>li:nth-child(n+4)]:pt-10">
            {grid.items.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex flex-col gap-3">
                <span
                  aria-hidden
                  className="flex size-11 items-center justify-center rounded-xl bg-[#fbe9e2] text-ember"
                >
                  <Icon className="size-6" strokeWidth={1.75} />
                </span>
                <h3 className="font-display text-[21px] font-bold leading-[27px] text-[#0c0c0c]">
                  {title}
                </h3>
                <p className="text-[15px] leading-[22px] text-[#5c5957]">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Sandstone card deck */}
      <section aria-labelledby="deck-title" className="band-rise bg-paper text-fg">
        <div className="container-x flex flex-col gap-14 pb-[128px] pt-16 sm:pt-24">
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,520px)_minmax(0,1fr)] lg:gap-14">
            <div className="flex flex-col gap-[22px]">
              <div className="flex flex-col gap-3">
                <p className="text-xs font-bold uppercase tracking-[0.06em] text-ember">
                  {deck.eyebrow}
                </p>
                <h2 id="deck-title" className="heading-xl text-[#0c0c0c]">
                  {deck.title}
                </h2>
              </div>
              <DeckTabs tabs={deck.tabs} />
            </div>
            <BrowserFrame url={deck.url} label={deck.label}>
              {deckVisual}
            </BrowserFrame>
          </div>
          <div>
            <h3 className="font-display text-[26px] font-bold leading-[1.2] tracking-[-0.01em] text-[#0c0c0c] sm:text-[32px] sm:leading-[38px]">
              {deck.builtInTitle}
            </h3>
            <dl className="mt-5">
              {deck.builtIn.map((b) => (
                <div
                  key={b.title}
                  className="flex flex-col gap-1.5 border-b border-[#e6e6e6] py-5 md:flex-row md:items-center md:gap-10"
                >
                  <dt className="font-display text-[19px] font-bold leading-[26px] text-[#0c0c0c] md:w-[440px] md:shrink-0">
                    {b.title}
                  </dt>
                  <dd className="text-[15px] leading-[22px] text-[#5c5c5c]">{b.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* Two options */}
      <section aria-labelledby="options-title" className="band-rise bg-[#110e0c] text-white">
        <div className="container-x flex flex-col gap-9 py-16 sm:py-[84px]">
          <div className="flex flex-col gap-3">
            <p className={`text-xs font-bold uppercase tracking-[0.06em] ${EMBER_TEXT}`}>
              {options.eyebrow}
            </p>
            <h2 id="options-title" className="heading-xl">
              {options.title}
            </h2>
            <p className="text-[17px] leading-[26px] text-[#b2b0ab]">{options.text}</p>
          </div>
          <ul className="grid gap-6 md:grid-cols-2">
            {options.items.map((o, i) => (
              <li
                key={o.tag}
                className={`flex flex-col items-start gap-3.5 rounded-[20px] bg-[#1a1613] p-7 ${
                  i === 0 ? "border-[1.75px] border-[#c8440e]" : "border border-[#38302b]"
                }`}
              >
                <span
                  className={`rounded-full bg-[#2e1f17] px-3 py-[5px] text-xs font-semibold uppercase leading-4 tracking-[0.05em] ${EMBER_TEXT}`}
                >
                  {o.tag}
                </span>
                <h3 className="font-display text-2xl font-bold leading-[30px]">{o.title}</h3>
                <p className="text-[15px] leading-[22px] text-[#b8b2ad]">{o.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Faq eyebrow={faq.eyebrow} title={faq.title} text={faq.text} items={faq.items} />
      <FinalCta eyebrow={cta.eyebrow} title={cta.title} text={cta.text} steps={cta.steps} />
    </>
  );
}
