import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Live test 21.12.2026: package.json had no "files" field, so `npm pack`
// shipped tests, TypeScript sources, sourcemaps and the tsconfig. This test
// packs for real (prepack builds dist/) and checks the list file by file.

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const ALLOWED = [
  /^package\.json$/,
  /^README\.md$/,
  /^CHANGELOG\.md$/,
  /^scripts\/postinstall\.js$/,
  /^dist\/[a-z-]+\.(js|d\.ts)$/,
];

function packList(): string[] {
  const out = execFileSync("npm", ["pack", "--dry-run", "--json"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const [result] = JSON.parse(out.slice(out.indexOf("["))) as Array<{ files: Array<{ path: string }> }>;
  return result.files.map((f) => f.path).sort();
}

describe("npm pack", () => {
  const files = packList();

  it("contains only production files", () => {
    const stray = files.filter((f) => !ALLOWED.some((re) => re.test(f)));
    expect(stray).toEqual([]);
  });

  it("contains every file the exports map points to", () => {
    const wanted = new Set<string>([pkg.main, pkg.types]);
    for (const entry of Object.values(pkg.exports) as Array<Record<string, string>>) {
      for (const target of Object.values(entry)) wanted.add(target);
    }
    const missing = [...wanted].map((p) => p.replace(/^\.\//, "")).filter((p) => !files.includes(p));
    expect(missing).toEqual([]);
  });

  it("ships the postinstall script that package.json runs", () => {
    expect(pkg.scripts.postinstall).toBe("node scripts/postinstall.js");
    expect(files).toContain("scripts/postinstall.js");
  });
}, 120_000);
