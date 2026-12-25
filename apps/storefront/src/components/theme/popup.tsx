import type { SectionInstance } from "@cartforge/theme-engine";
import { Icon } from "./icons";
import { PopupDialog } from "./popup-dialog";
import { Shell, ThemeImg, bool, num, str, type SectionCtx } from "./shared";

/**
 * The theme's popup (header group, so it can show on every page): a discount
 * code, an email signup, or a signup that then shows the code. The timing,
 * "don't show again" and the form run in the browser (popup-dialog.tsx).
 */
export function PopupSection({ section, ctx }: { section: SectionInstance; ctx: SectionCtx }) {
  const s = section.settings;
  const type =
    (["code", "signup", "signup_code"] as const).find((t) => t === s.popup_type) ?? "code";
  const layout =
    (["image_left", "image_right", "center"] as const).find((l) => l === s.layout) ?? "image_left";
  const media =
    layout === "center" ? (
      str(s, "icon") ? (
        <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-surface text-accent">
          <Icon name={str(s, "icon")} className="h-10 w-10" />
        </span>
      ) : null
    ) : (
      <ThemeImg
        ctx={ctx}
        id={s.image}
        sizes="(min-width: 768px) 400px, 0px"
        className="h-full w-full object-cover"
      />
    );
  return (
    <Shell section={section}>
      <PopupDialog
        id={section.id}
        type={type}
        layout={layout}
        media={media}
        eyebrow={str(s, "eyebrow")}
        heading={str(s, "heading")}
        headingSize={str(s, "heading_size")}
        text={str(s, "text")}
        // Only "Show a discount code" puts the code in the page; the signup kind
        // gets it from the server after the shopper signs up.
        code={type === "code" ? str(s, "code") : ""}
        buttonLabel={str(s, "button_label")}
        buttonLink={str(s, "button_link")}
        placeholder={str(s, "email_placeholder") || "Your email"}
        submitLabel={str(s, "submit_label") || "Join now"}
        consent={str(s, "consent")}
        privacyLink={str(s, "privacy_link")}
        successHeading={str(s, "success_heading")}
        successText={str(s, "success_text")}
        trigger={str(s, "trigger") || "delay"}
        delay={num(s, "delay", 5)}
        homeOnly={str(s, "pages") === "home"}
        mobile={bool(s, "show_on_mobile")}
        frequencyDays={num(s, "frequency_days", 7)}
        overlay={num(s, "overlay", 50)}
        editor={ctx.theme.preview}
      />
    </Shell>
  );
}
