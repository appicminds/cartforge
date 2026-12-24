import type { ReviewDateFormat } from "@cartforge/types";

const DAY = 86_400_000;

/**
 * A review or question date as Settings → Look asks: "12 Mar 2026" or "3 days ago".
 * Relative dates count whole days, so the server and the browser agree on the text.
 */
export function reviewDateFormatter(locale: string, format: ReviewDateFormat = "date") {
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
  if (format !== "relative") return (iso: string) => date.format(new Date(iso));
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return (iso: string, now = Date.now()) => {
    const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY));
    if (days < 7) return rel.format(-days, "day");
    if (days < 30) return rel.format(-Math.floor(days / 7), "week");
    if (days < 365) return rel.format(-Math.floor(days / 30), "month");
    return rel.format(-Math.floor(days / 365), "year");
  };
}
