// Keeps the SDK on 0.x (owner decision). Fails when a package version is not 0.x
// or when a pending changeset asks for a major bump of an SDK package.
//   node scripts/release/guard.mjs [repo-root]
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const SDK_PACKAGES = ["sdk", "testing", "check"];
const ZERO_X = /^0\.\d+\.\d+$/;

/** @param {string} root @returns {string[]} problems */
export function guard(root) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Set<string>} */
  const names = new Set();
  /** @type {Set<string>} */
  const versions = new Set();
  for (const dir of SDK_PACKAGES) {
    const pkg = JSON.parse(readFileSync(join(root, "packages", dir, "package.json"), "utf8"));
    names.add(pkg.name);
    versions.add(pkg.version);
    if (!ZERO_X.test(pkg.version)) problems.push(`${pkg.name} is ${pkg.version}: the SDK stays 0.x`);
    if (pkg.private) problems.push(`${pkg.name} is private`);
    if (pkg.publishConfig?.provenance !== true || pkg.publishConfig?.access !== "public") {
      problems.push(`${pkg.name} needs publishConfig { access: "public", provenance: true }`);
    }
  }
  if (versions.size > 1) problems.push(`the three SDK packages must share one version, found ${[...versions].join(", ")}`);
  const csDir = join(root, ".changeset");
  for (const f of readdirSync(csDir).filter((n) => n.endsWith(".md") && n !== "README.md")) {
    const front = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(csDir, f), "utf8"));
    for (const line of (front?.[1] ?? "").split("\n")) {
      const m = /^["']?([^"':]+)["']?\s*:\s*(\w+)\s*$/.exec(line.trim());
      if (m && m[2] === "major" && names.has(m[1] ?? "")) problems.push(`.changeset/${f}: major bump of ${m[1]} (use minor on 0.x)`);
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const problems = guard(resolve(process.argv[2] ?? process.cwd()));
  for (const p of problems) console.error(`release guard: ${p}`);
  if (problems.length === 0) console.log("release guard: ok (0.x, one fixed version, public, provenance)");
  process.exit(problems.length ? 1 : 0);
}
