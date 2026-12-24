import Link from "next/link";
import { FEATURES, LOGIN_URL, SIGNUP_URL } from "@/lib/site/site";
import { Logo } from "./logo";

type FooterLink = { href: string; label: string; external?: boolean };

const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Features",
    links: [
      ...FEATURES.map((f) => ({ href: f.href, label: f.title })),
      { href: "/run-your-business#analytics", label: "Analytics" },
    ],
  },
  {
    title: "ShopsYard",
    links: [
      { href: "/pricing#compare", label: "Compare plans" },
      { href: "/#themes", label: "Themes" },
      { href: "/pricing", label: "Pricing" },
      { href: SIGNUP_URL, label: "Start for free", external: true },
      { href: LOGIN_URL, label: "Log in", external: true },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/legal/terms", label: "Terms of service" },
      { href: "/legal/privacy", label: "Privacy policy" },
      { href: "/legal/acceptable-use", label: "Acceptable use" },
    ],
  },
];

export function Footer() {
  const link = "text-sm leading-5 text-fg-inverse-muted hover:text-fg-inverse";
  return (
    <footer className="bg-[#0b0c0e] text-fg-inverse">
      <div className="container-x grid gap-12 pb-14 pt-[72px] md:grid-cols-[320px_repeat(3,minmax(0,210px))] md:justify-between">
        <div className="flex flex-col gap-4">
          <Logo tone="light" />
          <p className="max-w-[300px] text-sm leading-5 text-fg-inverse-muted">
            The complete commerce platform for independent brands: store builder, payments, and
            every order in one place.
          </p>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="font-sans text-[15px] font-semibold leading-5 tracking-normal text-fg-inverse">
              {c.title}
            </h2>
            <ul className="mt-3 flex flex-col gap-3">
              {c.links.map((l) => (
                <li key={l.label}>
                  {l.external ? (
                    <a href={l.href} className={link}>
                      {l.label}
                    </a>
                  ) : (
                    <Link href={l.href} className={link}>
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container-x">
        <div className="flex flex-col gap-2 border-t border-white/10 pb-10 pt-7 text-sm text-fg-inverse-muted sm:flex-row sm:justify-between">
          <p>© {new Date().getFullYear()} ShopsYard</p>
          <p>Made for independent brands, everywhere.</p>
        </div>
      </div>
    </footer>
  );
}
