import { describe, expect, it } from "vitest";
import { quickCash } from "./money";

describe("quick cash buttons", () => {
  it("offers the exact amount and the next notes up", () => {
    // PKR has no minor unit here. Rs 1,170 due → exact, Rs 1,180, Rs 1,200, Rs 1,500
    expect(quickCash(1170, "PKR")).toEqual([1170, 1180, 1200, 1500]);
    // $11.70 due → exact, $12, $15, $20
    expect(quickCash(1170, "USD")).toEqual([1170, 1200, 1500, 2000]);
  });
});
