#!/usr/bin/env node
// Runs the extension checks over every extensions/<id> under a repo root.
//   check.mjs <manifest|scan> [repo-root]
// Loads the checker as TypeScript through Node's built-in type stripping, so
// no build step and no install is needed. Exits 1 on any finding.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { validateManifest, scanSources, checkPackageJson } from "../src/index.ts";
import { SDK_VERSION } from "@cadence-day/extensions-sdk/types";

const SOURCE = /\.(tsx?|jsx?|mjs)$/;
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const mode = process.argv[2];
if (mode !== "manifest" && mode !== "scan") {
  console.error("usage: check.mjs <manifest|scan> [repo-root]");
  process.exit(2);
}
const root = resolve(process.argv[3] ?? process.cwd());
const extRoot = join(root, "extensions");
const dirs = existsSync(extRoot)
  ? readdirSync(extRoot, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name)
  : [];

let failed = 0;
for (const name of dirs) {
  const dir = join(extRoot, name);
  let findings;
  try {
    if (mode === "manifest") {
      const m = join(dir, "manifest.json");
      findings = existsSync(m)
        ? validateManifest(json(m), SDK_VERSION)
        : [{ code: "manifest-malformed", message: "manifest.json is missing", path: "manifest.json" }];
      const pkg = join(dir, "package.json");
      if (existsSync(pkg)) findings.push(...checkPackageJson(json(pkg)));
    } else {
      const src = join(dir, "src");
      const files = existsSync(src)
        ? walk(src).filter((f) => SOURCE.test(f)).map((f) => ({ path: relative(dir, f), text: readFileSync(f, "utf8") }))
        : [];
      findings = scanSources(files);
    }
  } catch (e) {
    findings = [{ code: "manifest-malformed", message: `unreadable: ${e instanceof Error ? e.message : String(e)}` }];
  }
  for (const f of findings) {
    failed++;
    console.error(`${name}: ${f.code}${f.path ? ` (${f.path})` : ""}: ${f.message}`);
  }
  if (findings.length === 0) console.log(`${name}: ${mode} ok`);
}
if (dirs.length === 0) console.log(`${mode}: no extensions under extensions/ yet; nothing to check`);
process.exit(failed ? 1 : 0);
