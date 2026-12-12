import Image from "next/image";
import { BETA, LICENSE, PLANS } from "@/lib/site/plans";
import { EDITIONS, SIGNUP_URL } from "@/lib/site/site";
import { ButtonLink, CheckItem, Chip, Eyebrow } from "../ui";

/** "Section — Cloud vs Self-hosted": the two ways to run ShopsYard, side by side. */
export function Editions() {
  const from = Math.min(...PLANS.map((p) => p.monthly));
  return (
    <section
      id="editions"
      aria-labelledby="editions-title"
      className="band-rise overflow-hidden bg-espresso text-fg-inverse"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(800px 625px at 0% 44%, rgb(194 65 12 / 0.22), transparent 60%)",
        }}
      />
      <div className="container-x relative flex flex-col items-center gap-14 py-20 sm:py-28">
        <div className="flex max-w-[780px] flex-col items-center gap-4 text-center">
          <Eyebrow>Simple, transparent plans</Eyebrow>
          <h2 id="editions-title" className="display-section">
            Start free in beta.
            <br />
            Scale when you&apos;re ready.
          </h2>
          <p className="max-w-[720px] text-lg leading-[1.5] text-fg-inverse-muted sm:text-xl">
            Choose the plan that fits your brand today, and upgrade seamlessly as your store
            grows—hosting, security, and backups included.
          </p>
        </div>
        <div className="grid w-full gap-6 lg:grid-cols-2">
          <article className="flex min-h-[560px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border border-line bg-paper p-7 text-fg shadow-[var(--shadow-float)] sm:p-10">
            <div className="flex flex-col gap-[22px]">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-sans text-[15px] font-semibold leading-5 tracking-normal text-fg-muted">
                  {EDITIONS.cloud.name}
                </h3>
                <Chip tone="neutral">{EDITIONS.cloud.model}</Chip>
              </div>
              <div className="flex h-28 items-center justify-center rounded-[var(--radius-md)] bg-ember-soft px-5 py-3">
                <Image
                  src="/site/art/cloud-flow.svg"
                  alt=""
                  width={360}
                  height={84}
                  className="h-auto max-w-full"
                />
              </div>
              <p className="heading-lg">{EDITIONS.cloud.tagline}</p>
              <ul className="flex flex-col gap-3.5">
                {EDITIONS.cloud.points.map((p) => (
                  <CheckItem key={p}>{p}</CheckItem>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-ink/10 pt-6">
              <div className="flex flex-col gap-1">
                <p className="heading-md">From ${from} / month</p>
                {BETA && <p className="text-sm leading-5 text-ember">Free during beta</p>}
              </div>
              <ButtonLink href={SIGNUP_URL} variant="dark">
                Start for free
              </ButtonLink>
            </div>
          </article>
          <article className="flex min-h-[560px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border-[1.5px] border-ember bg-ink p-7 shadow-[var(--shadow-float)] sm:p-10">
            <div className="flex flex-col gap-[22px]">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-sans text-[15px] font-semibold leading-5 tracking-normal text-fg-inverse-muted">
                  {EDITIONS.selfHosted.name}
                </h3>
                <Chip tone="glow">{EDITIONS.selfHosted.model}</Chip>
              </div>
              <div className="flex h-28 items-center justify-center rounded-[var(--radius-md)] border border-line-dark bg-ink px-4 py-2">
                <Image src="/site/art/server-ownership.svg" alt="" width={210} height={100} />
              </div>
              <p className="heading-lg">{EDITIONS.selfHosted.tagline}</p>
              <ul className="flex flex-col gap-3.5">
                {EDITIONS.selfHosted.points.map((p) => (
                  <CheckItem key={p} tone="dark">
                    {p}
                  </CheckItem>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6">
              <div className="flex flex-col gap-1">
                <p className="heading-md">${LICENSE.price} one-time</p>
                <p className="text-sm leading-5 text-ember-bright">No monthly platform fee</p>
              </div>
              <ButtonLink href="/self-hosted" variant="white">
                Explore self-hosted
              </ButtonLink>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
