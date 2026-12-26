/**
 * The one look every email shares: a brand header, a white card with a heading,
 * text, an optional item list, totals and a button, then a footer. Table-based
 * with inline styles, because that is what email apps (Gmail, Outlook, Apple
 * Mail) reliably render. Everything passed in is plain text and gets escaped.
 */

export interface EmailItem {
  title: string;
  /** Left out on emails about saved items, which have no quantity. */
  quantity?: number;
  /** Shopper choices, already joined ("Sheila: Standard"). */
  detail?: string;
  /** Already formatted ("PKR 4,799"); omitted on emails that don't show prices. */
  amount?: string;
  /** Full https address of a small product picture. */
  image?: string;
}

/**
 * "platform": ShopsYard's own emails; "store": sent on behalf of a store, in its
 * colors, with its logo, website and contact email when it has them.
 */
export interface EmailBrand {
  kind: "platform" | "store";
  name: string;
  /** Full https address and display width in px. */
  logo?: { url: string; width: number };
  /** Button color and the text on it (#rrggbb). */
  color?: string;
  colorText?: string;
  /** Button corner radius in px; 40 = pill. */
  radius?: number;
  /** The store's website, linked in the footer. */
  url?: string;
  /** Shown in the footer so customers can reach the store. */
  contact?: string;
}

export interface EmailContent {
  brand: EmailBrand;
  /** Preview text shown next to the subject in the inbox. */
  preheader?: string;
  heading: string;
  paragraphs?: string[];
  items?: EmailItem[];
  /** [label, value] rows; the last one is shown bold as the total. */
  totals?: [string, string][];
  /** A highlighted box, e.g. how to pay. */
  note?: { title: string; body: string };
  button?: { label: string; url: string };
  /** A second, outlined button beside the first (e.g. "Approve"). */
  button2?: { label: string; url: string };
  /** A 1×1 image address that records the email was opened. */
  pixel?: string;
  /** Smaller text after the button. */
  after?: string[];
  /** Small print in the footer, e.g. why the email was sent. */
  footer?: string;
  /** A link under the footer text, e.g. "Unsubscribe from review emails". */
  footerLink?: { label: string; url: string };
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
/** Plain text with line breaks kept. */
const textHtml = (s: string) => esc(s).replace(/\n/g, "<br>");

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const INK = "#111214";
const MUTED = "#5b5f66";
const LINE = "#e7e5e4";
const ACCENT = { platform: "#c2410c", store: "#111214" } as const;

export function renderEmail(c: EmailContent): { html: string; text: string } {
  const accent = c.brand.color ?? ACCENT[c.brand.kind];
  const accentText = c.brand.colorText ?? "#ffffff";
  const radius = c.brand.radius === undefined || c.brand.radius >= 40 ? 999 : c.brand.radius;
  const p = (s: string, extra = "") =>
    `<p style="margin:0 0 16px;font:16px/1.6 ${FONT};color:${INK};${extra}">${textHtml(s)}</p>`;

  const header =
    c.brand.kind === "platform"
      ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="width:32px;height:32px;border-radius:8px;background:${accent};color:#fff;font:700 18px/32px ${FONT};text-align:center">S</td>
          <td style="padding-left:10px;font:700 20px/32px ${FONT};color:${INK};letter-spacing:-0.3px">${esc(c.brand.name)}</td>
        </tr></table>`
      : c.brand.logo
        ? `<img src="${esc(c.brand.logo.url)}" width="${c.brand.logo.width}" alt="${esc(c.brand.name)}" style="display:block;width:${c.brand.logo.width}px;max-width:100%;height:auto;border:0">`
        : `<div style="font:700 22px/1.3 ${FONT};color:${INK};letter-spacing:-0.3px">${esc(c.brand.name)}</div>`;

  const items = c.items?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;border-top:1px solid ${LINE}">
        ${c.items
          .map(
            (i) => `<tr>
              ${
                c.items!.some((x) => x.image)
                  ? `<td width="64" style="padding:12px 14px 12px 0;border-bottom:1px solid ${LINE};vertical-align:top">${
                      i.image
                        ? `<img src="${esc(i.image)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;object-fit:cover;border-radius:8px;border:1px solid ${LINE}">`
                        : `<div style="width:56px;height:56px;border-radius:8px;background:#f6f5f4"></div>`
                    }</td>`
                  : ""
              }
              <td style="padding:12px 0;border-bottom:1px solid ${LINE};font:15px/1.5 ${FONT};color:${INK};vertical-align:top">${esc(i.title)}${i.detail ? `<br><span style="color:${MUTED};font-size:13px">${esc(i.detail)}</span>` : ""}${i.quantity === undefined ? "" : `<br><span style="color:${MUTED};font-size:13px">Qty ${i.quantity}</span>`}</td>
              <td align="right" style="padding:12px 0;border-bottom:1px solid ${LINE};font:15px/1.5 ${FONT};color:${INK};white-space:nowrap;vertical-align:top">${i.amount ? esc(i.amount) : ""}</td>
            </tr>`,
          )
          .join("")}
      </table>`
    : "";

  const totals = c.totals?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">
        ${c.totals
          .map(([label, value], n, all) => {
            const last = n === all.length - 1;
            const style = last
              ? `padding:10px 0 0;font:700 17px/1.4 ${FONT};color:${INK}`
              : `padding:3px 0;font:15px/1.4 ${FONT};color:${MUTED}`;
            return `<tr><td style="${style}">${esc(label)}</td><td align="right" style="${style}">${esc(value)}</td></tr>`;
          })
          .join("")}
      </table>`
    : "";

  const note = c.note
    ? `<div style="margin:0 0 20px;padding:16px 18px;border-radius:10px;background:#f6f5f4;border:1px solid ${LINE}">
        <div style="font:700 14px/1.4 ${FONT};color:${INK};margin-bottom:6px">${esc(c.note.title)}</div>
        <div style="font:14px/1.6 ${FONT};color:${INK}">${textHtml(c.note.body)}</div>
      </div>`
    : "";

  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr>
        <td style="border-radius:${radius}px;background:${accent}">
          <a href="${esc(c.button.url)}" style="display:inline-block;padding:14px 28px;font:600 16px/1 ${FONT};color:${accentText};text-decoration:none;border-radius:${radius}px">${esc(c.button.label)}</a>
        </td>${
          c.button2
            ? `<td style="width:12px"></td><td style="border-radius:${radius}px;border:2px solid ${accent}">
          <a href="${esc(c.button2.url)}" style="display:inline-block;padding:12px 26px;font:600 16px/1 ${FONT};color:${accent};text-decoration:none;border-radius:${radius}px">${esc(c.button2.label)}</a>
        </td>`
            : ""
        }</tr></table>
      <p style="margin:0 0 16px;font:13px/1.6 ${FONT};color:${MUTED}">If the button doesn't work, copy this link into your browser:<br><a href="${esc(c.button.url)}" style="color:${MUTED};word-break:break-all">${esc(c.button.url)}</a></p>`
    : "";

  const after = (c.after ?? []).map((s) => p(s, `font-size:14px;color:${MUTED}`)).join("");

  const storeName = c.brand.url
    ? `<a href="${esc(c.brand.url)}" style="color:${INK};font-weight:600;text-decoration:none">${esc(c.brand.name)}</a>`
    : `<strong style="color:${INK}">${esc(c.brand.name)}</strong>`;
  const footer =
    c.brand.kind === "platform"
      ? `${esc(c.brand.name)} · The commerce platform you own`
      : `${storeName}${c.brand.url ? ` · <a href="${esc(c.brand.url)}" style="color:${MUTED}">${esc(c.brand.url.replace(/^https?:\/\//, ""))}</a>` : ""}${
          c.brand.contact
            ? `<br><a href="mailto:${esc(c.brand.contact)}" style="color:${MUTED}">${esc(c.brand.contact)}</a>`
            : ""
        }<br><span style="color:#9a9ea5">Powered by ShopsYard</span>`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(c.heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f3f1">
${c.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(c.preheader)}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3f1"><tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td style="padding:0 4px 20px">${header}</td></tr>
    <tr><td style="background:#ffffff;border-radius:16px;border:1px solid ${LINE};padding:36px 32px">
      <h1 style="margin:0 0 16px;font:700 24px/1.3 ${FONT};color:${INK};letter-spacing:-0.3px">${esc(c.heading)}</h1>
      ${(c.paragraphs ?? []).map((s) => p(s)).join("")}
      ${items}${totals}${note}${button}${after}
    </td></tr>
    <tr><td style="padding:20px 4px 0;font:12px/1.6 ${FONT};color:${MUTED}">
      ${c.footer ? `${textHtml(c.footer)}<br>` : ""}${c.footerLink ? `<a href="${esc(c.footerLink.url)}" style="color:${MUTED}">${esc(c.footerLink.label)}</a><br>` : ""}${footer}
    </td></tr>
  </table>
</td></tr></table>
${c.pixel ? `<img src="${esc(c.pixel)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">` : ""}
</body></html>`;

  const text = [
    c.heading,
    "",
    ...(c.paragraphs ?? []).flatMap((s) => [s, ""]),
    ...(c.items ?? []).map(
      (i) =>
        `${i.quantity === undefined ? "" : `${i.quantity} × `}${i.title}${i.detail ? ` (${i.detail})` : ""}${i.amount ? ` — ${i.amount}` : ""}`,
    ),
    ...(c.items?.length ? [""] : []),
    ...(c.totals ?? []).map(([l, v]) => `${l}: ${v}`),
    ...(c.totals?.length ? [""] : []),
    ...(c.note ? [c.note.title, c.note.body, ""] : []),
    ...(c.button ? [`${c.button.label}: ${c.button.url}`, ""] : []),
    ...(c.button2 ? [`${c.button2.label}: ${c.button2.url}`, ""] : []),
    ...(c.after ?? []).flatMap((s) => [s, ""]),
    "—",
    ...(c.footer ? [c.footer] : []),
    ...(c.footerLink ? [`${c.footerLink.label}: ${c.footerLink.url}`] : []),
    ...(c.brand.kind === "platform"
      ? [c.brand.name]
      : [
          [c.brand.name, c.brand.url].filter(Boolean).join(" · "),
          ...(c.brand.contact ? [c.brand.contact] : []),
          "Powered by ShopsYard",
        ]),
  ].join("\n");

  return { html, text };
}
