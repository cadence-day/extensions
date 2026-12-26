// End to end, offline: run the real bin with --yes into a temp directory,
// then the generated project's own scripts (typecheck, test, lint, validate,
// build). Dependencies resolve from this workspace's node_modules (a symlink),
// so no network is used; `npm run build` at the repository root must have
// built packages/sdk, testing and check first, as in CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pkgDir = join(import.meta.dirname, "..");
const repo = join(pkgDir, "..", "..");
const bin = join(pkgDir, "bin", "create-cadence-extension.mjs");
// Child processes must not inherit the root `npm test`'s workspace settings.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k)));

const CASES = [
  { name: "plain-blank", args: ["-t", "blank"] },
  { name: "agenda-peek", args: ["-t", "widget", "-p", "calendar.events,storage.kv"] },
  { name: "steps-card", args: ["-t", "metric-card"] },
  { name: "quiet-hours", args: ["-t", "preferences", "-p", "health.hourly,location.segments"] },
  { name: "js-blank", args: ["-t", "blank", "--no-ts"] },
  { name: "js-help-link", args: ["-t", "widget", "--no-ts", "-p", "links.open,storage.kv"] },
  { name: "js-steps-card", args: ["-t", "metric-card", "--no-ts"] },
];

test("the workspace is built (packages resolve through dist/)", () => {
  for (const p of ["sdk", "testing", "check"]) assert.ok(existsSync(join(repo, "packages", p, "dist", "index.js")), `run npm run build first: packages/${p}/dist is missing`);
});

for (const c of CASES) {
  test(`generated ${c.name} (${c.args.join(" ")}) typechecks, tests, lints, validates and builds`, { timeout: 180_000 }, () => {
    const cwd = mkdtempSync(join(tmpdir(), "cce-gen-"));
    try {
      const made = spawnSync(process.execPath, [bin, c.name, "--yes", "--no-install", "--no-git", "--author", "Test Author", ...c.args], { cwd, env, encoding: "utf8" });
      assert.equal(made.status, 0, made.stderr + made.stdout);
      const dir = join(cwd, c.name);
      symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"), "dir");
      for (const script of ["typecheck", "test", "lint", "validate", "build"]) {
        const r = spawnSync("npm", ["run", script], { cwd: dir, env, encoding: "utf8", shell: process.platform === "win32" });
        assert.equal(r.status, 0, `${c.name}: npm run ${script}\n${r.stdout}\n${r.stderr}`);
      }
      assert.ok(existsSync(join(dir, "dist", "src", "index.js")));
      assert.ok(existsSync(join(dir, "dist", "src", "index.d.ts")));
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}
