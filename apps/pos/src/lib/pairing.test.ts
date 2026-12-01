import { describe, expect, it } from "vitest";
import { formatPairingCode, normalizePairingCode } from "./pairing";

describe("pairing codes", () => {
  it("accepts codes typed with spaces, dashes or lower case", () => {
    expect(normalizePairingCode("abcd-2345")).toBe("ABCD2345");
    expect(normalizePairingCode(" ab cd 23 45 ")).toBe("ABCD2345");
  });

  it("rejects wrong lengths and look-alike characters", () => {
    expect(normalizePairingCode("ABC2345")).toBeNull();
    // Look-alikes are never in a code, so a misread is caught, not mis-sent.
    expect(normalizePairingCode("ABCDO234")).toBeNull();
    expect(normalizePairingCode("ABCDL234")).toBeNull();
  });

  it("formats for display", () => {
    expect(formatPairingCode("ABCD2345")).toBe("ABCD-2345");
  });
});
