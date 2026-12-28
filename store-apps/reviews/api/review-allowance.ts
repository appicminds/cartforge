import type { ReviewRequestUsage } from "@cartforge/types";

/** Year, month (1–12), day, hour, minute of an instant in a time zone. */
function partsIn(at: Date, timeZone: string) {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return partsIn(at, "UTC");
  }
  const p = Object.fromEntries(fmt.formatToParts(at).map((x) => [x.type, x.value]));
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour),
    min: Number(p.minute),
    s: Number(p.second),
  };
}

/** The allowance month of an instant, "2026-12", in the store's time zone. */
export function allowanceMonth(at: Date, timeZone: string): string {
  const { y, m } = partsIn(at, timeZone);
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** Midnight on the 1st of the month after `at`, in the store's time zone. */
export function allowanceResetsAt(at: Date, timeZone: string): Date {
  const { y, m } = partsIn(at, timeZone);
  const wantY = m === 12 ? y + 1 : y;
  const wantM = m === 12 ? 1 : m + 1;
  // Start from midnight UTC, then move by the zone's offset at that moment (twice, for DST edges).
  let guess = Date.UTC(wantY, wantM - 1, 1);
  for (let i = 0; i < 2; i++) {
    const p = partsIn(new Date(guess), timeZone);
    const local = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
    guess += Date.UTC(wantY, wantM - 1, 1) - local;
  }
  return new Date(guess);
}

export function allowanceLevel(used: number, limit: number): ReviewRequestUsage["level"] {
  if (used >= limit) return "reached";
  return used >= limit * 0.8 ? "near" : "ok";
}
