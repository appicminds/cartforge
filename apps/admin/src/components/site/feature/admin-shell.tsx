import { ArrowUpRight, ChevronLeft } from "lucide-react";

/**
 * "Admin Screenshot" frame: a dark browser bar with the address and a label pill,
 * then the picture.
 */
export function BrowserFrame({
  url,
  label,
  children,
}: {
  url: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="overflow-hidden rounded-2xl border-[1.25px] border-[#dedbd6] bg-paper shadow-[0_12px_32px_0_rgb(13_13_13/0.09)]">
      <div className="flex h-9 items-center justify-between gap-3 bg-[#0c0c0c] px-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="flex shrink-0 gap-[5px]">
            <span className="size-2 rounded-full bg-[#ff5f57]" />
            <span className="size-2 rounded-full bg-[#febc2e]" />
            <span className="size-2 rounded-full bg-[#28c840]" />
          </span>
          <span className="truncate text-[11px] font-medium text-[#b8b5b2]">{url}</span>
        </div>
        <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-[#572b1a] bg-[#21140f] px-2.5 py-1 text-[11px] font-semibold text-[#f5ede8]">
          <span aria-hidden className="size-1.5 rounded-full bg-[#f07036]" />
          {label}
        </span>
      </div>
      {children}
    </figure>
  );
}

/** The Settings menu, used by the settings mockups. */
export const SETTINGS_NAV = ["General", "Checkout", "Payments", "Markets", "Domains", "Team"];

/**
 * A static picture of the ShopsYard admin (dark menu, breadcrumb bar, page title
 * and white cards), used under the feature page heroes. Purely illustrative, so
 * it's hidden from assistive tech; the caption describes it.
 */
export function AdminShell({
  nav,
  active,
  back = false,
  crumbs,
  title,
  action,
  caption,
  children,
}: {
  nav: string[];
  active: string;
  /** Settings pages start their menu with "Back". */
  back?: boolean;
  crumbs: string[];
  title: string;
  action?: React.ReactNode;
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="overflow-hidden rounded-[18px] border border-white/10 bg-paper-2 text-left text-fg shadow-[0_40px_100px_-40px_rgb(0_0_0/0.7)]">
      <figcaption className="sr-only">{caption}</figcaption>
      <div aria-hidden className="flex lg:min-h-[540px]">
        <aside className="hidden w-[200px] shrink-0 flex-col gap-1 bg-ink px-3 py-4 text-[13px] text-fg-inverse-muted lg:flex">
          <span className="mb-4 flex items-center gap-2 px-2">
            <span className="flex size-7 items-center justify-center rounded-md bg-ember font-display text-base font-bold text-white">
              S
            </span>
            <span className="font-display text-[17px] font-semibold text-fg-inverse">
              ShopsYard
            </span>
          </span>
          {back && (
            <span className="flex items-center gap-1 px-3 py-1.5">
              <ChevronLeft className="size-3.5" /> Back
            </span>
          )}
          {nav.map((item) => (
            <span
              key={item}
              className={`rounded-lg px-3 py-[7px] ${item === active ? "bg-ember font-medium text-white" : ""}`}
            >
              {item}
            </span>
          ))}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 items-center justify-between gap-3 border-b border-line bg-paper px-5 text-xs">
            <span className="truncate text-fg-muted">
              {crumbs.map((c, i) => (
                <span key={c}>
                  {i > 0 && <span className="px-1.5">/</span>}
                  <span className={i === crumbs.length - 1 ? "text-fg" : ""}>{c}</span>
                </span>
              ))}
            </span>
            <span className="flex shrink-0 items-center gap-3">
              <span className="hidden items-center gap-0.5 font-medium text-ember sm:flex">
                View store <ArrowUpRight className="size-3" />
              </span>
              <span className="flex size-7 items-center justify-center rounded-full bg-ember-soft text-[11px] font-semibold text-ember">
                SY
              </span>
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-5 p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <span className="font-display text-lg font-semibold sm:text-xl">{title}</span>
              {action}
            </div>
            {children}
          </div>
        </div>
      </div>
    </figure>
  );
}

/** Ember button inside a mockup (not a real control). */
export function MockButton({
  children,
  tone = "ember",
}: {
  children: React.ReactNode;
  tone?: "ember" | "outline";
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold ${
        tone === "ember" ? "bg-ember text-white" : "border border-line bg-paper text-fg"
      }`}
    >
      {children}
    </span>
  );
}

/** White card with a title, as used throughout the admin. */
export function MockCard({
  title,
  aside,
  children,
  className = "",
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col gap-3.5 rounded-xl border border-line bg-paper p-4 sm:p-[18px] ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold">{title}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}
