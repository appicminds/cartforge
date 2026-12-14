import { Minus, Plus } from "lucide-react";

export interface FaqItem {
  q: string;
  a: string;
}

/**
 * "Section — FAQ": heading on the left, questions on the right. Each question is a
 * <details>, so it opens without JavaScript; the first two start open, as in the design.
 */
export function Faq({
  id = "faq",
  eyebrow,
  title,
  text,
  items,
  open = 2,
  layout = "split",
}: {
  id?: string;
  eyebrow: string;
  title: string;
  text: string;
  items: FaqItem[];
  open?: number;
  /** "split": heading left, questions right. "stacked": centered heading above the questions. */
  layout?: "split" | "stacked";
}) {
  const stacked = layout === "stacked";
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="border-t border-[#24211f] bg-[#0c0c0c] text-white"
    >
      <div
        className={`container-x grid gap-10 py-16 sm:py-[88px] ${
          stacked ? "max-w-[900px] lg:gap-12" : "lg:grid-cols-[400px_1fr] lg:gap-16"
        }`}
      >
        <div
          className={`flex flex-col gap-3.5 ${stacked ? "mx-auto max-w-[680px] items-center text-center" : ""}`}
        >
          <p className="text-xs font-bold uppercase tracking-[0.06em] text-[#f07036]">{eyebrow}</p>
          <h2
            id={`${id}-title`}
            className="font-display text-[34px] font-bold leading-[1.15] tracking-[-0.015em] sm:text-[42px] sm:leading-[48px]"
          >
            {title}
          </h2>
          <p className="text-base leading-6 text-[#adaba6]">{text}</p>
        </div>
        <div>
          {items.map((item, i) => (
            <details
              key={item.q}
              open={i < open}
              className="group border-b border-[#292929] py-5 [&_summary::-webkit-details-marker]:hidden"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
                <h3 className="font-display text-[19px] font-semibold leading-[26px] tracking-normal">
                  {item.q}
                </h3>
                <span
                  aria-hidden
                  className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#242424] text-white group-open:bg-[#c8440e]"
                >
                  <Plus className="size-4 group-open:hidden" strokeWidth={2.5} />
                  <Minus className="hidden size-4 group-open:block" strokeWidth={2.5} />
                </span>
              </summary>
              <p className="mt-2.5 text-[15px] leading-[22px] text-[#b8b2ad]">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
