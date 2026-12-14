import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { Eyebrow } from "../ui";

/** The four themes that ship with ShopsYard (see packages/theme-engine presets). */
export const THEMES = [
  {
    key: "noor",
    name: "Noor",
    tag: "Fashion · Modest wear",
    text: "Warm stone, black and soft gold, with an image slideshow and editorial collections.",
  },
  {
    key: "bazaar",
    name: "Bazaar",
    tag: "Fashion · Bold",
    text: "A full-width slideshow, big type and dense product grids for large catalogs.",
  },
  {
    key: "minimal",
    name: "Minimal",
    tag: "Any catalog · Clean",
    text: "One typeface, lots of white space and pill buttons that let products lead.",
  },
  {
    key: "foundry",
    name: "Foundry",
    tag: "Classic · Serif",
    text: "Calm and classic, with serif headings and a deep green color scheme.",
  },
] as const;

/** "Section — Themes Gallery": a 2×2 grid of theme cards. */
export function ThemesGallery() {
  return (
    <section
      id="themes"
      aria-labelledby="themes-title"
      className="band-rise bg-ink text-fg-inverse"
    >
      <div className="container-x flex flex-col gap-14 py-20 sm:py-28">
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow>Themes</Eyebrow>
          <h2 id="themes-title" className="display-section">
            Start beautiful. Make it yours.
          </h2>
          <p className="max-w-[820px] text-lg leading-[1.5] text-fg-inverse-muted sm:text-xl">
            Every theme is free. Change colors, fonts and sections in the editor, and preview every
            change before shoppers see it.
          </p>
        </div>
        <ul className="grid gap-6 md:grid-cols-2">
          {THEMES.map((t) => (
            <li
              key={t.key}
              className="flex flex-col gap-5 rounded-[var(--radius-lg)] border border-line-dark bg-ink-2 px-4 pb-6 pt-4"
            >
              <div className="relative aspect-[576/340] overflow-hidden rounded-[14px] bg-paper">
                <Image
                  src={`/site/themes/${t.key}.webp`}
                  alt={`The ${t.name} theme's home page`}
                  fill
                  sizes="(min-width: 768px) 600px, 100vw"
                  className="object-cover object-top"
                />
              </div>
              <div className="flex flex-col gap-2 px-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="heading-md">{t.name}</h3>
                    <span className="rounded-full bg-ember-bright/15 px-2.5 py-1 text-xs font-medium leading-4 text-ember-bright">
                      {t.tag}
                    </span>
                  </div>
                  <a
                    href={`/site/themes/${t.key}.webp`}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center gap-1.5 rounded-full border border-line-dark bg-ink-3 px-3.5 py-[7px] text-sm leading-5 hover:bg-line-dark"
                  >
                    Preview <span className="sr-only">{t.name}</span>
                    <ArrowUpRight aria-hidden className="size-3.5" />
                  </a>
                </div>
                <p className="text-base leading-[25px] text-fg-inverse-muted">{t.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
