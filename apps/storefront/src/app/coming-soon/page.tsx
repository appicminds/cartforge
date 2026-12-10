import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Countdown, PasswordForm, SignupForm } from "@/components/coming-soon-forms";
import { SocialLinks } from "@/components/theme/icons";
import { storefront } from "@/lib/api";
import { getTheme } from "@/lib/theme";

export const metadata: Metadata = {
  title: { absolute: "Coming soon" },
  robots: { index: false, follow: false },
};

const str = (v: unknown, fallback: string) =>
  typeof v === "string" && v.trim() ? v.trim() : fallback;

/**
 * Coming-soon mode: what shoppers see instead of the store (middleware rewrites every
 * page here). Content comes from the theme's "Coming soon page" settings.
 */
export default async function ComingSoonPage() {
  const [store, theme] = await Promise.all([storefront.store(), getTheme()]);
  // Not in coming-soon mode: the page is only shown in the theme editor's preview.
  if (!store.coming_soon && !theme.preview) redirect("/");

  const s = theme.data.settings;
  const header = theme.data.groups.header.find((x) => x.type === "header");
  const logoId = typeof header?.settings.logo === "string" ? header.settings.logo : null;
  const logo = logoId ? theme.images[logoId] : undefined;
  const imageId = typeof s.cs_image === "string" ? s.cs_image : null;
  const image = imageId ? theme.images[imageId] : undefined;
  const layout = image ? str(s.cs_layout, "split") : "minimal";
  const full = layout === "full";
  const launch =
    store.launch_at && new Date(store.launch_at).getTime() > Date.now() ? store.launch_at : null;
  const launchText = launch
    ? new Intl.DateTimeFormat(store.locale, { dateStyle: "long" }).format(new Date(launch))
    : null;
  const whatsapp = store.whatsapp
    ? `https://wa.me/${store.whatsapp}?text=${encodeURIComponent(`Hi ${store.name}!`)}`
    : null;
  const showSocial = s.cs_social !== false;

  const content = (
    <div
      className={`flex w-full max-w-xl flex-col gap-6 ${full || layout === "minimal" ? "items-center text-center" : "items-start"}`}
    >
      {logo ? (
        <img
          src={logo.medium_url ?? logo.url}
          alt={store.name}
          style={{ width: 160, height: "auto", maxHeight: 72 }}
          className={`object-contain ${full ? "brightness-0 invert" : ""}`}
        />
      ) : (
        <p className="font-heading text-2xl font-semibold tracking-tight">{store.name}</p>
      )}
      <div className="flex flex-col gap-3">
        <p
          className={`text-xs font-semibold uppercase tracking-[0.3em] ${full ? "text-white/80" : "text-accent"}`}
        >
          {str(s.cs_eyebrow, "Coming soon")}
        </p>
        <h1 className="text-4xl leading-tight sm:text-5xl" data-testid="coming-soon-heading">
          {str(s.cs_heading, "Something beautiful is on its way")}
        </h1>
        <p
          className={`max-w-prose text-base leading-relaxed ${full ? "text-white/85" : "text-muted"}`}
        >
          {str(
            s.cs_text,
            "We're putting the finishing touches on our new store. Leave your email and be the first to know when we open.",
          )}
        </p>
      </div>
      {launch && s.cs_countdown !== false && (
        <div
          className={`flex w-full flex-col gap-2 ${full || layout === "minimal" ? "items-center" : ""}`}
        >
          <Countdown to={launch} light={full} />
          <p className={`text-sm ${full ? "text-white/80" : "text-muted"}`}>Opening {launchText}</p>
        </div>
      )}
      {s.cs_signup !== false && (
        <SignupForm button={str(s.cs_signup_button, "Notify me")} light={full} />
      )}
      {showSocial && (
        <div
          className={`flex flex-wrap items-center gap-3 ${full || layout === "minimal" ? "justify-center" : ""}`}
        >
          <SocialLinks settings={s} />
          {whatsapp && (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm font-medium ${full ? "border-white/40" : "border-line hover:border-ink"}`}
              data-testid="coming-soon-whatsapp"
            >
              <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                <path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3m4.5 12.4c-.2.5-1.1 1-1.6 1-.4.1-.9.1-1.5-.1a12 12 0 0 1-5.6-4.9c-.4-.6-.7-1.5-.7-2.2a2.5 2.5 0 0 1 .8-1.8c.2-.2.4-.3.6-.3h.4c.2 0 .3 0 .5.4l.7 1.6c0 .2 0 .3-.1.5l-.5.6c-.1.1-.2.3-.1.5a7 7 0 0 0 3.4 3c.2.1.4 0 .5-.1l.6-.8c.2-.2.3-.2.5-.1l1.6.8c.2.1.4.2.4.3 0 .2 0 .9-.3 1.5" />
              </svg>
              Chat on WhatsApp
            </a>
          )}
        </div>
      )}
      {store.coming_soon_password && <PasswordForm light={full} />}
    </div>
  );

  const footer = (
    <p className={`text-xs ${full ? "text-white/70" : "text-muted"}`}>
      © {new Date().getFullYear()} {store.name}
    </p>
  );

  if (full && image)
    return (
      <div
        className="relative flex min-h-[100svh] flex-col bg-black text-white"
        data-testid="coming-soon"
      >
        <img
          src={image.large_url ?? image.url}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-60"
        />
        <div className="relative flex flex-1 items-center justify-center px-5 py-16">{content}</div>
        <div className="relative pb-6 text-center">{footer}</div>
      </div>
    );

  if (layout === "split" && image)
    return (
      <div className="flex min-h-[100svh] flex-col md:flex-row" data-testid="coming-soon">
        <div className="relative h-[38svh] md:order-2 md:h-auto md:w-1/2">
          <img
            src={image.large_url ?? image.url}
            alt={image.alt || ""}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
        <div className="flex flex-1 flex-col justify-between gap-10 px-5 py-10 md:w-1/2 md:px-14 md:py-16">
          <div className="flex flex-1 items-center">{content}</div>
          {footer}
        </div>
      </div>
    );

  return (
    <div className="flex min-h-[100svh] flex-col bg-bg" data-testid="coming-soon">
      <div className="flex flex-1 items-center justify-center px-5 py-16">{content}</div>
      <div className="pb-6 text-center">{footer}</div>
    </div>
  );
}
