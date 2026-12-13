import Image from "next/image";
import Link from "next/link";
import { Play, ShoppingBag } from "lucide-react";

/** "Hero Section": studio photograph, the statement, and two floating moments. */
export function HomeHero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate overflow-hidden bg-ink text-fg-inverse"
    >
      <Image
        src="/site/photos/hero-studio.webp"
        alt=""
        priority
        fill
        sizes="100vw"
        className="-z-20 object-cover object-[70%_center]"
      />
      {/* Contrast scrim: dark on the left for the text, fading to ink at the bottom. */}
      <div
        aria-hidden
        className="absolute inset-0 -z-10"
        style={{
          background:
            "linear-gradient(90deg, rgb(17 18 20 / 0.92) 0%, rgb(17 18 20 / 0.7) 38%, rgb(17 18 20 / 0.1) 70%), linear-gradient(180deg, rgb(17 18 20 / 0) 0%, rgb(17 18 20 / 0.1) 75%, rgb(17 18 20 / 0.94) 100%)",
        }}
      />
      <div className="container-x flex min-h-[560px] flex-col justify-center gap-12 py-24 lg:min-h-[625px] lg:flex-row lg:items-center lg:justify-between lg:py-[100px]">
        <div className="flex max-w-[620px] flex-col gap-6">
          <h1 id="hero-title" className="display-hero">
            Make it.
            <br />
            <span className="text-white">Sell it.</span>{" "}
            <span className="text-ember-bright">Grow it.</span>
          </h1>
          <p className="max-w-[540px] text-lg leading-[1.5] tracking-[-0.005em] sm:text-xl">
            ShopsYard is the commerce platform for independent brands: a store you&apos;re proud of,
            payments your customers trust, and every order in one place.
          </p>
        </div>
        <div className="flex flex-col items-start gap-4 lg:items-end lg:pt-[180px]">
          <div className="float-slow flex h-[74px] w-full max-w-[344px] items-center justify-between gap-4 rounded-[var(--radius-md)] bg-paper py-3.5 pl-4 pr-[18px] text-fg shadow-[var(--shadow-float)]">
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex size-10 items-center justify-center rounded-[var(--radius-sm)] bg-ember-soft text-ember"
              >
                <ShoppingBag className="size-5" />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-xs font-medium leading-4 text-fg-muted">
                  New order · just now
                </span>
                <span className="text-[15px] font-semibold leading-5">#1042 · Mariam A.</span>
              </span>
            </div>
            <span className="heading-md">$129.00</span>
          </div>
          <Link
            href="#admin"
            className="flex items-center gap-3 rounded-full border border-line-dark bg-ink/80 py-2 pl-2.5 pr-[18px] hover:bg-ink"
          >
            <span
              aria-hidden
              className="flex size-[34px] items-center justify-center rounded-full bg-paper text-ink"
            >
              <Play className="size-3.5 fill-current" />
            </span>
            <span className="flex flex-col gap-px">
              <span className="text-sm leading-5">Take the tour</span>
              <span className="text-xs font-medium leading-4 text-fg-inverse-muted">
                See Noor Studio on ShopsYard
              </span>
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}
