import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("framing", () => {
  it("only this site may frame its pages, and nobody the admin", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const policy = (source: string) => rules.find((r) => r.source === source)?.headers.find((h) => h.key === "Content-Security-Policy")?.value;
    // When two rules match a path, Next.js sends the later one.
    expect(rules.map((r) => r.source)).toEqual(["/:path*", "/admin/:path*"]);
    expect(policy("/:path*")).toBe("frame-ancestors 'self'");
    expect(policy("/admin/:path*")).toBe("frame-ancestors 'none'");
  });
});
