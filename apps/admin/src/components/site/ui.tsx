import Link from "next/link";
import { ArrowRight, CircleCheck, type LucideIcon } from "lucide-react";

/**
 * Building blocks of the ShopsYard component library in Figma
 * (Button/*, Badge/*, List/*, the icon badges and status chips).
 */

type Tone = "dark" | "light";

/** Small uppercase label above a heading ("UI/Eyebrow"). */
export function Eyebrow({ children, tone = "dark" }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <p className={`eyebrow ${tone === "dark" ? "text-ember-bright" : "text-ember"}`}>{children}</p>
  );
}

const BUTTON = {
  ember: "bg-ember text-white hover:bg-ember-hover",
  white: "bg-paper text-fg hover:bg-paper-2",
  dark: "bg-ink text-white hover:bg-ink-3",
  glass: "border border-white/15 bg-white/[0.06] text-fg-inverse hover:bg-white/10",
  outline: "border border-line bg-paper text-fg hover:bg-paper-2",
} as const;

/** Pill button with a trailing arrow ("Button/Primary *", "Button/Outline *"). */
export function ButtonLink({
  href,
  children,
  variant = "ember",
  size = "md",
  arrow = true,
  className = "",
}: {
  href: string;
  children: React.ReactNode;
  variant?: keyof typeof BUTTON;
  size?: "sm" | "md";
  arrow?: boolean;
  className?: string;
}) {
  const cls = `inline-flex items-center justify-center gap-2 rounded-full text-[15px] font-semibold leading-5 whitespace-nowrap transition-colors ${size === "sm" ? "px-[18px] py-2.5" : "px-[22px] py-3.5"} ${BUTTON[variant]} ${className}`;
  const inner = (
    <>
      {children}
      {arrow && <ArrowRight aria-hidden className="size-4" />}
    </>
  );
  // Sign-up and log-in are app routes outside this route group: use a plain link.
  return href.startsWith("/signup") || href.startsWith("/login") || href.startsWith("http") ? (
    <a href={href} className={cls}>
      {inner}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  );
}

/** Pill with a dot ("Badge/Eyebrow Pill"), used above hero headings. */
export function EyebrowPill({
  children,
  tone = "dark",
}: {
  children: React.ReactNode;
  tone?: Tone;
}) {
  return (
    <p
      className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium leading-[18px] ${
        tone === "dark"
          ? "border border-line-dark bg-ink-2 text-fg-inverse"
          : "border border-line bg-paper text-fg"
      }`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-ember-bright" />
      {children}
    </p>
  );
}

/** A tick and a line of text ("List/Check Item Light|Dark"). */
export function CheckItem({
  children,
  tone = "light",
}: {
  children: React.ReactNode;
  tone?: Tone;
}) {
  return (
    <li className="flex items-start gap-3">
      <CircleCheck
        aria-hidden
        className={`mt-0.5 size-5 shrink-0 ${tone === "dark" ? "text-ember-bright" : "text-ember"}`}
      />
      <span
        className={`text-base leading-[25px] ${tone === "dark" ? "text-fg-inverse" : "text-fg"}`}
      >
        {children}
      </span>
    </li>
  );
}

/** A 44px square holding a line icon (the pillar and card badges). */
export function IconBadge({ icon: Icon, tone = "dark" }: { icon: LucideIcon; tone?: Tone }) {
  return (
    <span
      aria-hidden
      className={`flex size-11 shrink-0 items-center justify-center rounded-xl border ${
        tone === "dark"
          ? "border-ember-bright/30 bg-ink text-ember-bright"
          : "border-ember/20 bg-ember-soft text-ember"
      }`}
    >
      <Icon className="size-6" strokeWidth={1.75} />
    </span>
  );
}

const CHIP = {
  emerald: "bg-emerald-soft text-emerald",
  ember: "bg-ember-soft text-ember",
  glow: "bg-ember-bright/15 text-ember-bright",
  neutral: "bg-paper-2 text-fg-muted",
  outline: "border border-line bg-paper text-fg-muted",
  ink: "bg-ink text-fg-inverse",
} as const;

/** Small rounded status label ("Paid", "Live", "Coming soon"). */
export function Chip({
  children,
  tone = "emerald",
  className = "",
}: {
  children: React.ReactNode;
  tone?: keyof typeof CHIP;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium leading-4 ${CHIP[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/** A grey row inside a UI card: label on the left, something on the right. */
export function Row({
  children,
  className = "bg-paper-2",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius-sm)] px-2.5 py-2 ${className}`}
    >
      {children}
    </div>
  );
}

/** Option pill inside a UI card (sizes, currencies, payment methods). */
export function Opt({
  children,
  active = false,
  accent = false,
  soft = false,
}: {
  children: React.ReactNode;
  active?: boolean;
  accent?: boolean;
  /** Grey fill instead of an outline for inactive options. */
  soft?: boolean;
}) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-medium leading-4 ${
        accent
          ? "bg-ember text-white"
          : active
            ? "bg-ink text-fg-inverse"
            : soft
              ? "bg-paper-2 text-fg"
              : "border border-line bg-paper text-fg"
      }`}
    >
      {children}
    </span>
  );
}
