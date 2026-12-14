import { PLANS } from "@/lib/site/plans";
import { Eyebrow } from "../ui";

/** "Section — Built For Every Stage": three stage cards and a value bar. */
export function Stages() {
  const scaleStaff = PLANS.find((p) => p.key === "scale")?.features.find((f) => /staff/.test(f));
  const stages = [
    {
      eyebrow: "Launch fast",
      title: "First-time makers",
      text: "Pick a free theme, add your first products with custom options, and start selling with zero monthly fees during beta.",
      value: "$0",
      label: "Monthly platform cost in beta",
    },
    {
      eyebrow: "Grow sales",
      title: "Independent brands",
      text: "Schedule flash sales on specific collections, accept local & global payments, and sell in USD, GBP, EUR & AED.",
      value: "0%",
      label: "ShopsYard platform fee",
    },
    {
      eyebrow: "Scale fast",
      title: "Growing storefronts",
      text: "Unlock more staff accounts, scheduled drops, multi-currency markets, and priority support as orders grow.",
      value: scaleStaff?.match(/\d+/)?.[0] ?? "15",
      label: "Staff accounts on Scale",
    },
  ];
  return (
    <section aria-labelledby="stages-title" className="bg-paper-2 text-fg">
      <div className="container-x flex flex-col gap-14 py-20 sm:py-28">
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow tone="light">For every stage of your brand</Eyebrow>
          <h2 id="stages-title" className="display-section max-w-[880px]">
            Start small today.
            <br />
            Own the stack tomorrow.
          </h2>
        </div>
        <div className="grid gap-[26px] lg:grid-cols-3">
          {stages.map((s) => (
            <article
              key={s.title}
              className="flex min-h-[300px] flex-col justify-between gap-6 rounded-[var(--radius-lg)] border border-line bg-paper p-8 shadow-[var(--shadow-soft)]"
            >
              <div className="flex flex-col gap-3">
                <Eyebrow tone="light">{s.eyebrow}</Eyebrow>
                <h3 className="heading-md">{s.title}</h3>
                <p className="text-base leading-[25px] text-fg-muted">{s.text}</p>
              </div>
              <div className="border-t border-ink/[0.08] pt-5">
                <p className="heading-lg text-ember">{s.value}</p>
                <p className="text-sm leading-5 text-fg-muted">{s.label}</p>
              </div>
            </article>
          ))}
        </div>
        <ul className="grid gap-8 border-t border-ink/10 pt-9 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Fast storefronts", "Server-rendered pages built for instant mobile browsing."],
            [
              "Automatic SSL & backups",
              "Security certificates and daily backups handled on Cloud.",
            ],
            ["Stock reservation", "Cart inventory held during checkout so you never oversell."],
            ["No vendor lock-in", "Export your products, orders, and customer data anytime."],
          ].map(([t, d]) => (
            <li key={t} className="flex flex-col gap-1.5 leading-5">
              <span className="text-[15px] font-semibold">{t}</span>
              <span className="text-sm text-fg-muted">{d}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
