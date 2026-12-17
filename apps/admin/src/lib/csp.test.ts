import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_OWNED_PATHS, buildCsp } from "./csp";

const directive = (csp: string, name: string) =>
  csp
    .split("; ")
    .find((d) => d.startsWith(`${name} `))
    ?.split(" ")
    .slice(1);

describe("buildCsp", () => {
  it("locks down scripts, plugins, framing and form posts in production", () => {
    const csp = buildCsp();
    expect(directive(csp, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directive(csp, "object-src")).toEqual(["'none'"]);
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "form-action")).toEqual(["'self'"]);
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://vercel.com"]);
  });

  it("allows eval and websockets only in development", () => {
    expect(directive(buildCsp({ dev: true }), "script-src")).toContain("'unsafe-eval'");
    expect(directive(buildCsp({ dev: true }), "connect-src")).toContain("ws:");
    expect(buildCsp()).not.toContain("unsafe-eval");
  });

  it("lets the theme editor frame an http storefront", () => {
    const csp = buildCsp({ storefrontUrl: "http://shop.internal:8080/some/path" });
    expect(directive(csp, "frame-src")).toContain("http://shop.internal:8080");
  });
});

describe("ADMIN_OWNED_PATHS", () => {
  it("covers every top-level route the app renders", () => {
    const app = join(__dirname, "../app");
    const routes = ["(app)", "(site)"].flatMap((group) =>
      readdirSync(join(app, group), { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("("))
        .map((e) => e.name),
    );
    expect([...routes].sort()).toEqual([...ADMIN_OWNED_PATHS].sort());
  });
});
