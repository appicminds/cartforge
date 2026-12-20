import { describe, expect, it } from "vitest";
import { colorSwatch, guessBaseColors, isColorOption } from "./colors";

describe("colours", () => {
  it("knows colour option names", () => {
    expect(["Color", "colours", "Shade"].every(isColorOption)).toBe(true);
    expect(isColorOption("Size")).toBe(false);
  });

  it("prefers a value's own swatch to its name's", () => {
    expect(colorSwatch("Navy", "#000080")).toBe("#000080");
    expect(colorSwatch("Navy")).toBe("#1f2a6b");
    expect(colorSwatch("Desert Dusk")).toBeUndefined();
  });

  it("guesses base colours from the name, then the swatch", () => {
    expect(guessBaseColors("Crimson")).toEqual(["Red"]);
    expect(guessBaseColors("Navy and white stripe")).toEqual(["Navy", "White"]);
    expect(guessBaseColors("Navy blue")).toEqual(["Navy"]);
    expect(guessBaseColors("Rose gold")).toEqual(["Rose gold"]);
    expect(guessBaseColors("Desert Dusk", "#c2876b")).toEqual(["Brown"]);
    expect(guessBaseColors("Sea glass", "#16807a")).toEqual(["Green"]);
    expect(guessBaseColors("Night", "#1f2a6b")).toEqual(["Navy"]);
    expect(guessBaseColors("Snowfall", "#f4f4f4")).toEqual(["White"]);
    expect(guessBaseColors("Mystery")).toEqual([]);
  });
});
