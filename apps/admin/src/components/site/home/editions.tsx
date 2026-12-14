import Link from "next/link";
import { LICENSE } from "@/lib/site/plans";
import { PricingPlans } from "../pricing-plans";
import { Eyebrow } from "../ui";

/** "Section — Plans": the Cloud pricing tables from /pricing, plus a pointer to the self-hosted license. */
export function Editions() {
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
        <PricingPlans compareHref="/pricing#compare" />
        <p className="text-center text-base leading-[25px] text-fg-inverse-muted">
          Prefer to run it on your own server? The self-hosted license is ${LICENSE.price} one-time,
          with no monthly platform fee.{" "}
          <Link
            href="/self-hosted"
            className="font-medium text-fg-inverse underline underline-offset-4 hover:text-white"
          >
            Explore self-hosted
          </Link>
        </p>
      </div>
    </section>
  );
}
