import { describe, expect, it } from "vitest";
import { withStatementTimeout } from "./prisma.service";

describe("withStatementTimeout", () => {
  const base = "postgresql://u:p@db:5432/shop?schema=public";

  it("adds statement_timeout through the options parameter", () => {
    const url = new URL(withStatementTimeout(base, 60_000));
    expect(url.searchParams.get("options")).toBe("-c statement_timeout=60000");
    expect(url.searchParams.get("schema")).toBe("public");
    expect(url.username).toBe("u");
  });

  it("leaves the URL alone when turned off or when options are already set", () => {
    expect(withStatementTimeout(base, 0)).toBe(base);
    const own = `${base}&options=-c%20search_path%3Dx`;
    expect(withStatementTimeout(own, 60_000)).toBe(own);
  });
});
