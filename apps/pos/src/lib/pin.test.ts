import { describe, expect, it } from "vitest";
import { verifyPin } from "./pin";

// Produced by the server's hashPin("4821", 1000, "0123456789abcdef") — apps/api/src/pos/pin.test.ts.
const STORED =
  "pbkdf2-sha256$1000$MDEyMzQ1Njc4OWFiY2RlZg==$2KIayqyY2tOGgIfvBJMU3moAiod7ZbmLTInqY9WWVEc=";

describe("PIN check on the register", () => {
  it("accepts the PIN the server hashed, and nothing else", async () => {
    expect(await verifyPin("4821", STORED)).toBe(true);
    expect(await verifyPin("4822", STORED)).toBe(false);
    expect(await verifyPin("4821", "garbage")).toBe(false);
  });
});
