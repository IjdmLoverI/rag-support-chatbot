import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const PANEL = path.resolve(import.meta.dirname, "..", "..", "src", "app", "admin", "(panel)");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return /^(page|layout)\.tsx$/.test(entry.name) ? [full] : [];
  });
}

/**
 * The (panel) layout is not a security boundary: an RSC request can skip it and render a page
 * segment alone. So every page and layout must reach the container through the session check.
 */
describe("admin panel pages", () => {
  const sources = files(PANEL).map((file) => ({ file: path.relative(PANEL, file), text: readFileSync(file, "utf8") }));

  it("finds the pages", () => {
    expect(sources.length).toBeGreaterThanOrEqual(9);
  });

  it.each(sources.map((s) => [s.file, s.text]))("%s checks the session before reading data", (_file, text) => {
    expect(text).toMatch(/await (adminPageContainer|requireAdminPage)\(\)/);
    expect(text).not.toMatch(/from "@\/lib\/container"/);
  });
});
