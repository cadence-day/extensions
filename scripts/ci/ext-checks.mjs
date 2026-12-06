#!/usr/bin/env node
// Named stubs for the CI jobs that need the SDK code (R2 extracts it).
//   node scripts/ci/ext-checks.mjs <manifest|scan|fake-host> [repo-root]
// While no extension exists AND the owning package has no source, the job
// reports STUB and passes. It never passes once an extension exists without
// the real package behind it, so adding an extension before R2 fails CI. After
// R2, the package defines the matching `ext:<mode>` npm script and this file
// runs it.
import { existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** mode -> owning workspace dir and the npm script it must define once real */
export const MODES = {
  manifest: { workspace: "packages/check", script: "ext:manifest" },
  scan: { workspace: "packages/check", script: "ext:scan" },
  "fake-host": { workspace: "packages/testing", script: "ext:fake-host" },
};

/** @param {string} root */
export function extensionDirs(root) {
  const dir = join(root, "extensions");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name);
}

/**
 * @param {keyof typeof MODES} mode
 * @param {string} root
 * @returns {{ status: "stub" | "run" | "fail", message: string, workspace?: string, script?: string }}
 */
export function plan(mode, root) {
  const { workspace, script } = MODES[mode];
  const exts = extensionDirs(root);
  const real = existsSync(join(root, workspace, "src"));
  if (!real && exts.length === 0) {
    return { status: "stub", message: `STUB (${mode}): ${workspace} is not extracted yet (R2) and there is no extension to check. Passing vacuously.` };
  }
  if (!real) {
    return { status: "fail", message: `FAIL (${mode}): extensions exist (${exts.join(", ")}) but ${workspace} has no source (R2 not merged). A stub must not pass real extensions.` };
  }
  return { status: "run", message: `${mode}: running ${script} in ${workspace}`, workspace, script };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const mode = /** @type {keyof typeof MODES} */ (process.argv[2]);
  if (!(mode in MODES)) {
    console.error(`usage: ext-checks.mjs <${Object.keys(MODES).join("|")}> [repo-root]`);
    process.exit(2);
  }
  const root = resolve(process.argv[3] ?? process.cwd());
  const p = plan(mode, root);
  console.log(p.message);
  if (p.status === "fail") process.exit(1);
  if (p.status === "run") {
    const r = spawnSync("npm", ["run", String(p.script), `--workspace=${p.workspace}`], { cwd: root, stdio: "inherit" });
    process.exit(r.status ?? 1);
  }
}
