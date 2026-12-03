import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS, code128 } from "@cartforge/ui";

describe("Code 128 receipt barcodes", () => {
  it("has a well-formed table: 107 symbols of 11 modules (stop 13)", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, i) => {
      const sum = [...p].reduce((n, d) => n + Number(d), 0);
      expect(sum, `symbol ${i}`).toBe(i === 106 ? 13 : 11);
    });
  });

  it("encodes start B, the text, a check symbol and stop", () => {
    const bars = code128("C1-1-000042")!;
    // start + 11 characters + check = 13 symbols × 6 widths, + 7 for stop
    expect(bars).toHaveLength(13 * 6 + 7);
    expect(bars.reduce((a, b) => a + b, 0)).toBe(13 * 11 + 13);
    expect(bars.slice(0, 6)).toEqual([2, 1, 1, 2, 1, 4]);
  });

  it("computes the check symbol (known example)", () => {
    // "PJJ123C": 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879; 879 mod 103 = 55.
    const bars = code128("PJJ123C")!;
    const check = bars.slice(8 * 6, 9 * 6).join("");
    expect(check).toBe(CODE128_PATTERNS[55]);
  });

  it("refuses text it can't encode", () => {
    expect(code128("")).toBeNull();
    expect(code128("ä")).toBeNull();
  });
});
