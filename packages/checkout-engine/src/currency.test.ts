import { describe, expect, it } from "vitest";
import { formatMinorUnits, minorDigits } from "./currency";

describe("currency decimals", () => {
  it("is fixed, not taken from the runtime's CLDR data", () => {
    expect(minorDigits("PKR")).toBe(0);
    expect(minorDigits("pkr")).toBe(0);
    expect(minorDigits("JPY")).toBe(0);
    expect(minorDigits("USD")).toBe(2);
    expect(minorDigits("AED")).toBe(2);
    expect(minorDigits("KWD")).toBe(3);
    expect(minorDigits("XYZ")).toBe(2);
  });

  it("formats stored minor units with those decimals", () => {
    const f = (m: number | bigint, c: string) =>
      formatMinorUnits(m, c, "en-US").replace(/\s/g, " ");
    expect(f(4799, "PKR")).toBe("PKR 4,799");
    expect(f(1999, "USD")).toBe("$19.99");
    expect(f(1500, "KWD")).toBe("KWD 1.500");
    expect(f(1999n, "JPY")).toBe("¥1,999");
  });
});
