import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SignupForm } from "./signup-form";
import { Eyebrow } from "./ui";

export interface CtaStep {
  title: string;
  href?: string;
}

/**
 * "Section — Pre-Footer & Final CTA": a warm espresso band with the email sign-up
 * on the left and three numbered steps on the right ("List/Onboarding Step").
 */
export function FinalCta({
  eyebrow,
  title,
  text,
  steps,
}: {
  eyebrow: string;
  /** Two lines; the break falls between them. */
  title: [string, string];
  text: string;
  steps: CtaStep[];
}) {
  return (
    <section
      aria-labelledby="final-cta-title"
      className="band-rise overflow-hidden bg-espresso text-fg-inverse"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(60% 60% at 35% 18%, rgb(251 122 60 / 0.3), rgb(194 65 12 / 0.14) 55%, transparent 100%)",
        }}
      />
      <div className="container-x relative grid items-center gap-12 py-20 sm:py-28 lg:grid-cols-[540px_minmax(0,620px)] lg:justify-between">
        <div className="flex flex-col gap-6">
          <Eyebrow>{eyebrow}</Eyebrow>
          <h2 id="final-cta-title" className="display-section lg:whitespace-nowrap">
            {title[0]}
            <br />
            {title[1]}
          </h2>
          <p className="max-w-[500px] text-lg leading-[1.5] text-fg-inverse-muted sm:text-xl">
            {text}
          </p>
          <SignupForm id="final-email" />
        </div>
        <ol className="flex flex-col gap-1">
          {steps.map((s, i) => {
            const inner = (
              <>
                <span className="font-display text-lg font-semibold leading-6 text-ember-bright">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="heading-lg flex-1">{s.title}</span>
                <ArrowRight aria-hidden className="size-5 shrink-0 text-fg-inverse-muted" />
              </>
            );
            const cls = "flex items-center gap-7 border-b border-white/[0.14] py-6";
            return (
              <li key={s.title}>
                {s.href ? (
                  <Link href={s.href} className={`${cls} group hover:text-ember-bright`}>
                    {inner}
                  </Link>
                ) : (
                  <div className={cls}>{inner}</div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
