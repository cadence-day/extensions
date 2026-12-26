#!/usr/bin/env node
// Runs the cadence-day/extensions checker (@cadence-day/extensions-check) on
// this extension: the manifest validator, the source scan (the "never" list)
// and the runtime-dependency rule. The same checks run on every pull request
// to the extensions repository. Exits 1 on any finding.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";

const root = join(import.meta.dirname, "..");
const json = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

const sources = walk(join(root, "src"))
  .filter((f) => /\.(tsx?|jsx?|mjs)$/.test(f))
  .map((f) => ({ path: relative(root, f), text: readFileSync(f, "utf8") }));
const findings = [
  ...validateManifest(json("manifest.json"), SDK_VERSION, { providers: OAUTH_PROVIDERS }),
  ...scanSources(sources),
  ...checkPackageJson(json("package.json")),
];
for (const f of findings) console.error(`${f.code}${f.path ? ` (${f.path})` : ""}: ${f.message}`);
if (findings.length === 0) console.log(`validate: ok (manifest, ${sources.length} source files, dependencies) against SDK ${SDK_VERSION}`);
process.exit(findings.length ? 1 : 0);
