import Link from "next/link";
import { Suspense } from "react";
import { CheckoutBack } from "./checkout-back";
import { Icon } from "@/components/theme/icons";
import { storefront } from "@/lib/api";
import { getTheme } from "@/lib/theme";

/**
 * The slim header on the checkout page: back one step (to the cart from Information), the store's logo, and a way to
 * ask for help. The store's own header and footer are left out so nothing pulls the
 * shopper away mid-checkout. On the order confirmation page ("order") it leads back to
 * the store instead, and the help link reads simply "WhatsApp".
 */
export async function CheckoutHeader({ variant = "checkout" }: { variant?: "checkout" | "order" }) {
  const order = variant === "order";
  const [store, theme] = await Promise.all([storefront.store(), getTheme()]);
  const header = theme.data.groups.header.find((s) => s.type === "header");
  const s = header?.settings ?? {};
  const logo = typeof s.logo === "string" ? theme.images[s.logo] : undefined;
  const width = Math.min(typeof s.logo_width === "number" ? s.logo_width : 140, 180);
  const help = theme.data.settings.checkout_help !== false;
  const wa = store.whatsapp?.replace(/\D/g, "");
  const helpHref = wa
    ? `https://wa.me/${wa}?text=${encodeURIComponent(order ? "Hi, I have a question about my order." : "Hi, I need help with my order.")}`
    : store.contact_email
      ? `mailto:${store.contact_email}`
      : null;

  return (
    <header className="border-b border-line bg-bg" data-testid="checkout-header">
      <div className="sf-container grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-3 md:h-[4.75rem]">
        {order ? (
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 justify-self-start text-sm font-medium"
          >
            <svg
              aria-hidden
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            Back to store
          </Link>
        ) : (
          <Suspense fallback={<span />}>
            <CheckoutBack />
          </Suspense>
        )}
        <Link href="/" className="justify-self-center font-heading text-xl tracking-tight">
          {logo ? (
            <img
              src={logo.medium_url ?? logo.url}
              alt={store.name}
              width={width}
              style={{ width, height: "auto", maxHeight: 48 }}
              className="max-w-[40vw] object-contain"
            />
          ) : (
            store.name
          )}
        </Link>
        <div className="justify-self-end text-sm">
          {order && helpHref ? (
            <a
              href={helpHref}
              {...(wa && { target: "_blank", rel: "noopener noreferrer" })}
              className="sf-ty-highlight inline-flex items-center gap-2 font-semibold"
            >
              {wa ? "WhatsApp" : "Contact us"}
            </a>
          ) : (
            help &&
            helpHref && (
              <a
                href={helpHref}
                {...(wa && { target: "_blank", rel: "noopener noreferrer" })}
                className="inline-flex items-center gap-2"
              >
                <span className="hidden text-muted sm:inline">Need help?</span>
                {wa ? (
                  <>
                    <Icon name="whatsapp" className="h-[18px] w-[18px]" />
                    <span className="hidden font-medium sm:inline">WhatsApp</span>
                    <span className="sr-only sm:hidden">Chat on WhatsApp</span>
                  </>
                ) : (
                  <span className="font-medium">Contact us</span>
                )}
              </a>
            )
          )}
        </div>
      </div>
    </header>
  );
}
