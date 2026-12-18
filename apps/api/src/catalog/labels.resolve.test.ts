import { describe, expect, it } from "vitest";
import { isLowStock, resolveLabels, type LabelDef } from "./labels.resolve";

const label = (key: string, position: number, extra: Partial<LabelDef> = {}): LabelDef => ({
  id: key,
  key,
  name: key.toUpperCase(),
  style: "neutral",
  position,
  kind: "manual",
  enabled: true,
  ...extra,
});

describe("resolveLabels", () => {
  it("puts the product's own labels first, in its order", () => {
    const out = resolveLabels({
      own: [label("exclusive", 5), label("limited", 2)],
      rules: [label("ramadan", 0)],
      auto: [label("new", 0, { kind: "auto" })],
      hideAuto: false,
    });
    expect(out.map((l) => l.key)).toEqual(["exclusive", "limited"]);
  });

  it("fills up to two from rules and automatic labels by rank", () => {
    const out = resolveLabels({
      own: [],
      rules: [label("ramadan", 3)],
      auto: [label("new", 1, { kind: "auto" }), label("low_stock", 9, { kind: "auto" })],
      hideAuto: false,
    });
    expect(out.map((l) => l.key)).toEqual(["new", "ramadan"]);
  });

  it("skips switched-off labels and duplicates", () => {
    const out = resolveLabels({
      own: [label("exclusive", 0), label("gift", 1, { enabled: false })],
      rules: [label("exclusive", 0), label("ramadan", 2)],
      auto: [],
      hideAuto: false,
    });
    expect(out.map((l) => l.key)).toEqual(["exclusive", "ramadan"]);
  });

  it("hides rules and automatic labels when asked", () => {
    const out = resolveLabels({
      own: [label("exclusive", 4)],
      rules: [label("ramadan", 0)],
      auto: [label("new", 0, { kind: "auto" })],
      hideAuto: true,
    });
    expect(out).toEqual([{ key: "exclusive", text: "EXCLUSIVE", style: "neutral" }]);
  });
});

describe("isLowStock", () => {
  it("needs every buyable size to be low", () => {
    expect(
      isLowStock([
        { available: true, stock_left: 2 },
        { available: false, stock_left: null },
      ]),
    ).toBe(true);
    expect(
      isLowStock([
        { available: true, stock_left: 2 },
        { available: true, stock_left: null },
      ]),
    ).toBe(false);
    expect(isLowStock([{ available: false, stock_left: null }])).toBe(false);
  });
});
