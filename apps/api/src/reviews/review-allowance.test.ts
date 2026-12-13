import { describe, expect, it } from "vitest";
import { reviewRequestAllowance } from "@cartforge/types";
import { allowanceLevel, allowanceMonth, allowanceResetsAt } from "./review-allowance";

describe("review request allowance", () => {
  it("maps plans to monthly limits, unknown plans to the smallest", () => {
    expect(reviewRequestAllowance("trial")).toBe(100);
    expect(reviewRequestAllowance("starter")).toBe(100);
    expect(reviewRequestAllowance("growth")).toBe(500);
    expect(reviewRequestAllowance("scale")).toBe(1000);
    expect(reviewRequestAllowance("enterprise-x")).toBe(100);
    expect(reviewRequestAllowance(null)).toBe(100);
  });

  it("counts months in the store's time zone", () => {
    const at = new Date("2026-12-31T20:00:00Z");
    expect(allowanceMonth(at, "UTC")).toBe("2026-12");
    expect(allowanceMonth(at, "Asia/Karachi")).toBe("2027-01");
    expect(allowanceMonth(at, "America/New_York")).toBe("2026-12");
    expect(allowanceMonth(at, "Not/AZone")).toBe("2026-12");
  });

  it("resets at midnight on the 1st, store time", () => {
    expect(allowanceResetsAt(new Date("2026-12-13T10:00:00Z"), "UTC").toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(
      allowanceResetsAt(new Date("2026-12-13T10:00:00Z"), "Asia/Karachi").toISOString(),
    ).toBe("2026-12-31T19:00:00.000Z");
    // Across a DST change (New York is UTC-4 on 1 April).
    expect(
      allowanceResetsAt(new Date("2027-03-20T10:00:00Z"), "America/New_York").toISOString(),
    ).toBe("2027-04-01T04:00:00.000Z");
  });

  it("warns from 80%", () => {
    expect(allowanceLevel(79, 100)).toBe("ok");
    expect(allowanceLevel(80, 100)).toBe("near");
    expect(allowanceLevel(100, 100)).toBe("reached");
    expect(allowanceLevel(120, 100)).toBe("reached");
  });
});
