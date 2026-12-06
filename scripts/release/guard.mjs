// Keeps the SDK on 0.x (owner decision). Fails when a package version is not 0.x
// or when a pending changeset asks for a major bump of an SDK package.
//   node scripts/release/guard.mjs [repo-root]
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

/**
 * Extension packages (`extensions/<id>`, published as `@cadence-day/ext-<id>`)
 * version on their own: the manifest's `version` is what the app pins, so an
 * extension change never bumps the SDK and an SDK release only patches the
 * extension's pinned dependency.
 * They stay out of the SDK's fixed (and any linked) group, publish publicly
 * with provenance, and keep `manifest.json` at the package's version
 * (`sync-manifest-versions.mjs` copies it in the Version packages PR).
 * @param {string} root @returns {string[]} problems
 */
export function guardExtensions(root) {
  /** @type {string[]} */
  const problems = [];
  const extRoot = join(root, "extensions");
  if (!existsSync(extRoot)) return problems;
  const cfgPath = join(root, ".changeset", "config.json");
  const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf8")) : {};
  /** @type {Set<string>} */
  const grouped = new Set([...(cfg.fixed ?? []), ...(cfg.linked ?? [])].flat());
  for (const e of readdirSync(extRoot, { withFileTypes: true })) {
    const pkgPath = join(extRoot, e.name, "package.json");
    if (!e.isDirectory() || !existsSync(pkgPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    const want = `@cadence-day/ext-${e.name}`;
    if (pkg.name !== want) problems.push(`extensions/${e.name} must be named ${want}, found ${pkg.name}`);
    if (pkg.private) problems.push(`${pkg.name} is private`);
    if (pkg.publishConfig?.provenance !== true || pkg.publishConfig?.access !== "public") {
      problems.push(`${pkg.name} needs publishConfig { access: "public", provenance: true }`);
    }
    if (grouped.has(pkg.name)) problems.push(`${pkg.name} is in a fixed or linked group: extensions version on their own`);
    const manPath = join(extRoot, e.name, "manifest.json");
    if (!existsSync(manPath)) {
      problems.push(`${pkg.name} has no manifest.json`);
      continue;
    }
    if (!(pkg.files ?? []).includes("manifest.json")) problems.push(`${pkg.name} must publish manifest.json (package.json files)`);
    const man = JSON.parse(readFileSync(manPath, "utf8"));
    if (man.id !== e.name) problems.push(`extensions/${e.name}/manifest.json id is ${man.id}, not ${e.name}`);
    if (man.version !== pkg.version) problems.push(`${pkg.name}: manifest.json version ${man.version} != package.json ${pkg.version}`);
  }
  return problems;
}

/** changesets/action major -> the @changesets/cli major it supports. */
const ACTION_TO_CLI = { 1: 2, 2: 3 };

/**
 * The release workflow's changesets/action must match the installed
 * @changesets/cli major (action v1 with CLI v2, action v2 with CLI v3). A
 * mismatch only fails on the first release run, so it is checked here.
 * @param {string} root @returns {string[]} problems
 */
export function checkActionPairing(root) {
  const wf = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  const m = /uses:\s*changesets\/action@[0-9a-f]{40}\s*#\s*v(\d+)\.\d+\.\d+/.exec(wf);
  if (!m) return ["release.yml: changesets/action must be pinned to a full SHA with a `# vX.Y.Z` comment"];
  const actionMajor = Number(m[1]);
  const range = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).devDependencies?.["@changesets/cli"] ?? "";
  const cliMajor = Number(/(\d+)\./.exec(range)?.[1]);
  const want = /** @type {Record<number, number>} */ (ACTION_TO_CLI)[actionMajor];
  if (want === undefined) return [`release.yml: changesets/action v${actionMajor} is not in the known pairing table`];
  return want === cliMajor ? [] : [`changesets/action v${actionMajor} needs @changesets/cli v${want}, but package.json has "${range}"`];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = resolve(process.argv[2] ?? process.cwd());
  const problems = [...guard(root), ...guardExtensions(root), ...checkActionPairing(root)];
  for (const p of problems) console.error(`release guard: ${p}`);
  if (problems.length === 0) console.log("release guard: ok (0.x, one fixed version, public, provenance, extensions versioned on their own, changesets action matches CLI)");
  process.exit(problems.length ? 1 : 0);
}
