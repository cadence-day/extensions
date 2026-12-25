import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..");

test("npm pack --dry-run lists only bin, src, templates and the always-included files", () => {
  const r = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const listed = JSON.parse(r.stdout)[0].files.map((/** @type {{ path: string }} */ f) => f.path).sort();
  const { files, bin } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  for (const p of listed) {
    assert.ok(/^(package\.json|README\.md|LICENSE|CHANGELOG\.md)$/.test(p) || files.some((/** @type {string} */ f) => p.startsWith(`${f}/`)), `${p} is outside ${files}`);
    assert.ok(!/(^|\/)test\/|\.test\.mjs$|(^|\/)\.env|\.tgz$|node_modules/.test(p), `${p} must not ship`);
  }
  for (const must of [bin["create-cadence-extension"].replace(/^\.\//, ""), "LICENSE", "README.md", "templates/shared/LICENSE.tpl", "templates/shared/gitignore.tpl", "src/cli.mjs"]) {
    assert.ok(listed.includes(must), `${must} is missing from the tarball`);
  }
});

test("the bin is an executable node script", () => {
  const head = readFileSync(join(dir, "bin", "create-cadence-extension.mjs"), "utf8").split("\n")[0];
  assert.equal(head, "#!/usr/bin/env node");
});
