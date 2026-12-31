import { describe, expect, it } from "vitest";
import { pkTime, txnRef } from "./jazzcash";

describe("JazzCash transaction reference", () => {
  it("is T, the Pakistan time and 5 letters or digits, within JazzCash's 20 characters", () => {
    const now = new Date("2026-12-30T07:00:05Z");
    const ref = txnRef(now);
    expect(ref).toMatch(/^T\d{14}[0-9A-Z]{5}$/);
    expect(ref.length).toBeLessThanOrEqual(20);
    expect(ref.startsWith(`T${pkTime(now)}`)).toBe(true);
  });

  it("doesn't repeat for payments started in the same second", () => {
    const now = new Date();
    const refs = new Set(Array.from({ length: 5000 }, () => txnRef(now)));
    expect(refs.size).toBe(5000);
  });
});
