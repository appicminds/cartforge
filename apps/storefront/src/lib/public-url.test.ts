import { describe, expect, it } from "vitest";
import { publicUrl } from "./public-url";

describe("publicUrl", () => {
  const internal = new URL("http://localhost:3100/products/tee?x=1");

  it("drops the internal port behind a proxy", () => {
    expect(publicUrl(internal, "silsilastudio.shopsyard.com", "https").toString()).toBe(
      "https://silsilastudio.shopsyard.com/products/tee?x=1",
    );
  });

  it("keeps a port the shopper used", () => {
    expect(publicUrl(internal, "northwind.shops.localhost:3100", "http").toString()).toBe(
      "http://northwind.shops.localhost:3100/products/tee?x=1",
    );
  });

  it("uses the first forwarded protocol and ignores others", () => {
    expect(publicUrl(internal, "shop.example", "https, http").protocol).toBe("https:");
    expect(publicUrl(internal, "shop.example", "ftp").protocol).toBe("http:");
  });

  it("leaves the address alone without a public host", () => {
    expect(publicUrl(internal, "", null).toString()).toBe(internal.toString());
  });
});
