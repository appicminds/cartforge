/** Set by middleware only; incoming copies from clients are always overwritten. */
export const STORE_HEADER = "x-cf-store-id";
export const SITE_HEADER = "x-cf-site-url";
/** Set when the host belongs to no (active) store: the layout renders without store data. */
export const NO_STORE_HEADER = "x-cf-no-store";
/** Set when a store without a domain is being previewed on the shared address (`/?store=<handle>`). */
export const PREVIEW_HEADER = "x-cf-store-preview";
/** Remembers the previewed store's handle between pages. */
export const PREVIEW_COOKIE = "cf_store_preview";
/** Query parameter that starts (`?store=<handle>`) or ends (`?store=`) a preview. */
export const PREVIEW_PARAM = "store";
/** Set by middleware from the theme-preview cookie: render that theme's saved draft. */
export const THEME_PREVIEW_HEADER = "x-cf-theme-preview";
/** Remembers a theme preview (theme editor, preview links) between pages. */
export const THEME_PREVIEW_COOKIE = "cf_theme_preview";
/** `?theme_preview=<token>` starts a theme preview, `?theme_preview=` ends it. */
export const THEME_PREVIEW_PARAM = "theme_preview";
/** Theme previews only: `?view=<name>` shows that alternate template (editor). */
export const TEMPLATE_VIEW_HEADER = "x-cf-template-view";
/** Coming-soon mode: "closed" = show the coming-soon page; "pass" = a staff/tester pass is in use. */
export const COMING_SOON_HEADER = "x-cf-coming-soon";
/** Holds a coming-soon pass (from the password form or a staff link). */
export const ACCESS_COOKIE = "cf_access";
/** `?access=<pass>`: a staff link from the admin; kept in ACCESS_COOKIE. */
export const ACCESS_PARAM = "access";
/**
 * Set on the checkout page ("1") and the order confirmation page ("order"): the layout shows
 * a slim checkout header and no footer.
 */
export const CHECKOUT_HEADER = "x-cf-checkout";
