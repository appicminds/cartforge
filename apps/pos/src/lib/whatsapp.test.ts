import { describe, expect, it } from "vitest";
import { whatsappLink, whatsappNumber } from "./whatsapp";

describe("WhatsApp receipts", () => {
  it("turns local numbers into international ones", () => {
    expect(whatsappNumber("0300 1234567", "PK")).toBe("923001234567");
    expect(whatsappNumber("0300-1234567", "pk")).toBe("923001234567");
    expect(whatsappNumber("+44 7700 900123")).toBe("447700900123");
    expect(whatsappNumber("0092 300 1234567")).toBe("923001234567");
  });

  it("needs the shop's country for a local number", () => {
    expect(whatsappNumber("0300 1234567")).toBeNull();
  });

  it("lets staff pick the contact when the number can't be used", () => {
    expect(whatsappLink(null, "Hi & thanks")).toBe("https://wa.me/?text=Hi%20%26%20thanks");
  });
});
