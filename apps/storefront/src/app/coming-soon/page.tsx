import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { StorefrontImage } from "@cartforge/types";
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
 * Where the collage puts the store's photos on wide screens: around the edges, never
 * under the text in the middle. [left/right %, top %, width px, rotation°].
 */
const SPOTS: { side: "left" | "right"; x: number; y: number; w: number; r: number }[] = [
  { side: "left", x: 4, y: 9, w: 150, r: -4 },
  { side: "right", x: 6, y: 6, w: 170, r: 3 },
  { side: "left", x: 13, y: 41, w: 120, r: 2 },
  { side: "right", x: 3, y: 42, w: 135, r: -3 },
  { side: "left", x: 3, y: 63, w: 160, r: 3 },
  { side: "right", x: 13, y: 71, w: 150, r: -2 },
  { side: "left", x: 22, y: 4, w: 96, r: 5 },
  { side: "right", x: 24, y: 80, w: 100, r: 4 },
];

/** Product photos for the collage: one per product, in the store's featured order. */
async function productPhotos(): Promise<StorefrontImage[]> {
  const photos: StorefrontImage[] = [];
  try {
    // Products without photos are skipped; look a few pages in before giving up.
    for (let page = 1; page <= 3 && photos.length < SPOTS.length; page++) {
      const res = await storefront.products({ sort: "featured", page, page_size: 48 });
      for (const p of res.data) {
        const img = p.images.find((i) => !i.video);
        if (img) photos.push(img);
      }
      if (page >= res.meta.total_pages) break;
    }
  } catch {
    // No photos: the page falls back to text only.
  }
  return photos.slice(0, SPOTS.length);
}

const src = (i: StorefrontImage) => i.medium_url ?? i.large_url ?? i.url;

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

  // split and full need the page's own image; the collage needs a few product photos.
  let layout = str(s.cs_layout, "collage");
  if ((layout === "split" || layout === "full") && !image) layout = "collage";
  const photos = layout === "collage" ? await productPhotos() : [];
  if (layout === "collage" && photos.length < 3) layout = "minimal";
  const full = layout === "full";
  const centered = layout !== "split";

  const launch =
    store.launch_at && new Date(store.launch_at).getTime() > Date.now() ? store.launch_at : null;
  const launchText = launch
    ? new Intl.DateTimeFormat(store.locale, { day: "numeric", month: "short" }).format(
        new Date(launch),
      )
    : null;
  const whatsapp = store.whatsapp
    ? `https://wa.me/${store.whatsapp}?text=${encodeURIComponent(`Hi ${store.name}!`)}`
    : null;
  const showSocial = s.cs_social !== false;
  const muted = full ? "text-white/75" : "text-muted";

  const brand = logo ? (
    <img
      src={logo.medium_url ?? logo.url}
      alt={store.name}
      style={{ width: 132, height: "auto", maxHeight: 56 }}
      className={`object-contain ${full ? "brightness-0 invert" : ""}`}
    />
  ) : (
    <p className="font-heading text-xl font-semibold tracking-tight">{store.name}</p>
  );

  // Top bar (Telescope): the brand, and when the store opens.
  const topBar = (
    <header className="relative z-10 flex items-center justify-between gap-4 px-5 py-5 md:px-8">
      {brand}
      <p className={`text-right text-[11px] font-medium uppercase tracking-[0.2em] ${muted}`}>
        {launchText ? `Opens ${launchText}` : str(s.cs_eyebrow, "Coming soon")}
      </p>
    </header>
  );

  // Bottom bar: copyright, and the way in for testers.
  const bottomBar = (
    <footer
      className={`relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 py-5 text-xs md:px-8 ${muted}`}
    >
      <p>
        © {new Date().getFullYear()} {store.name}
      </p>
      {store.coming_soon_password && <PasswordForm light={full} />}
    </footer>
  );

  const content = (
    <div
      className={`flex w-full max-w-xl flex-col gap-7 ${centered ? "items-center text-center" : "items-start"}`}
    >
      <div className={`flex flex-col gap-4 ${centered ? "items-center" : "items-start"}`}>
        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.25em] ${
            full
              ? "border-white/30 bg-white/10 text-white backdrop-blur-md"
              : "border-line text-accent"
          }`}
        >
          <span className="relative flex h-2 w-2" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
          </span>
          {str(s.cs_eyebrow, "Coming soon")}
        </span>
        <h1
          className="text-[2.6rem] leading-[1.05] tracking-tight sm:text-6xl"
          data-testid="coming-soon-heading"
        >
          {str(s.cs_heading, "Something beautiful is on its way")}
        </h1>
        <p
          className={`max-w-md text-base leading-relaxed sm:text-lg ${full ? "text-white/85" : "text-muted"}`}
        >
          {str(
            s.cs_text,
            "We're putting the finishing touches on our new store. Leave your email and be the first to know when we open.",
          )}
        </p>
      </div>
      {launch && s.cs_countdown !== false && <Countdown to={launch} light={full} />}
      {s.cs_signup !== false && (
        <SignupForm button={str(s.cs_signup_button, "Notify me")} light={full} />
      )}
      {showSocial && (
        <div className={`flex flex-wrap items-center gap-3 ${centered ? "justify-center" : ""}`}>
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
    </div>
  );

  // Text over a full-screen image (Kit): a gradient keeps the text readable.
  if (full && image)
    return (
      <div
        className="relative flex min-h-[100svh] flex-col bg-black text-white"
        data-testid="coming-soon"
        data-layout="full"
      >
        <img
          src={image.large_url ?? image.url}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/35 to-black/80"
          aria-hidden
        />
        {topBar}
        <main className="relative flex flex-1 items-center justify-center px-5 py-10">
          {content}
        </main>
        {bottomBar}
      </div>
    );

  if (layout === "split" && image)
    return (
      <div
        className="flex min-h-[100svh] flex-col md:flex-row"
        data-testid="coming-soon"
        data-layout="split"
      >
        <div className="relative h-[38svh] md:order-2 md:h-auto md:w-1/2">
          <img
            src={image.large_url ?? image.url}
            alt={image.alt || ""}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
        <div className="flex flex-1 flex-col md:w-1/2">
          {topBar}
          <main className="flex flex-1 items-center px-5 py-8 md:px-14">{content}</main>
          {bottomBar}
        </div>
      </div>
    );

  // Product photos around the text (Telescope); on phones a fanned stack above it (corner).
  if (layout === "collage")
    return (
      <div
        className="relative flex min-h-[100svh] flex-col overflow-hidden bg-bg"
        data-testid="coming-soon"
        data-layout="collage"
      >
        <div className="pointer-events-none absolute inset-0 hidden lg:block" aria-hidden>
          {photos.map((p, i) => {
            const spot = SPOTS[i]!;
            return (
              <img
                key={i}
                src={src(p)}
                alt=""
                className="absolute aspect-[3/4] rounded-2xl object-cover shadow-[0_18px_40px_-18px_rgba(0,0,0,0.45)]"
                style={{
                  [spot.side]: `${spot.x}%`,
                  top: `${spot.y}%`,
                  width: spot.w,
                  transform: `rotate(${spot.r}deg)`,
                }}
              />
            );
          })}
        </div>
        {topBar}
        <main className="relative flex flex-1 flex-col items-center justify-center gap-8 px-5 py-6 lg:py-10">
          <div className="relative h-56 w-full max-w-xs lg:hidden" aria-hidden>
            {photos.slice(0, 3).map((p, i) => (
              <img
                key={i}
                src={src(p)}
                alt=""
                className="absolute left-1/2 top-1/2 aspect-[3/4] w-36 rounded-2xl object-cover shadow-[0_18px_40px_-18px_rgba(0,0,0,0.5)]"
                style={{
                  transform: `translate(-50%, -50%) translateX(${[0, -78, 78][i]}px) rotate(${[0, -9, 9][i]}deg) scale(${i ? 0.86 : 1})`,
                  zIndex: i ? 1 : 2,
                }}
              />
            ))}
          </div>
          {content}
        </main>
        {bottomBar}
      </div>
    );

  return (
    <div
      className="flex min-h-[100svh] flex-col bg-bg"
      data-testid="coming-soon"
      data-layout="minimal"
    >
      {topBar}
      <main className="flex flex-1 items-center justify-center px-5 py-10">{content}</main>
      {bottomBar}
    </div>
  );
}
