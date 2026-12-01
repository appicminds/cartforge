import { describe, expect, it } from "vitest";
import { hashPin, verifyPin } from "./pin";

/** Same vector as apps/pos/src/lib/pin.test.ts (the register's Web Crypto check). */
const PIN_VECTOR = {
  pin: "4821",
  stored: hashPin("4821", 1000, Buffer.from("0123456789abcdef")),
};

describe("POS PINs", () => {
  it("verifies the right PIN only", () => {
    const stored = hashPin("4821", 1000);
    expect(stored.split("$")).toHaveLength(4);
    expect(verifyPin("4821", stored)).toBe(true);
    expect(verifyPin("4822", stored)).toBe(false);
    expect(verifyPin("4821", "nonsense")).toBe(false);
  });

  it("produces the fixed vector the register checks", () => {
    expect(PIN_VECTOR.stored).toBe(
      "pbkdf2-sha256$1000$MDEyMzQ1Njc4OWFiY2RlZg==$2KIayqyY2tOGgIfvBJMU3moAiod7ZbmLTInqY9WWVEc=",
    );
  });
});
