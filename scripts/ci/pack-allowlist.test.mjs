import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
// Always-included files npm adds, plus each package's `files` allow-list.
// CHANGELOG.md appears once Changesets writes the first one (Version PR).
const ALWAYS = /^(package\.json|README(\.md)?|LICENSE|CHANGELOG(\.md)?)$/i;

for (const pkg of ["sdk", "testing", "check"]) {
  test(`npm pack --dry-run of packages/${pkg} lists only its files allow-list`, () => {
    const dir = resolve(root, "packages", pkg);
    /** @type {{ files: string[] }} */
    const { files } = JSON.parse(readFileSync(resolve(dir, "package.json"), "utf8"));
    const r = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const listed = JSON.parse(r.stdout)[0].files.map((/** @type {{ path: string }} */ f) => f.path);
    assert.ok(listed.includes("dist/index.js") && listed.includes("dist/index.d.ts"), "run `npm run build` first: dist is missing");
    assert.ok(listed.includes("LICENSE") && listed.includes("README.md"));
    for (const p of listed) {
      const ok = ALWAYS.test(p) || files.some((f) => p === f || p.startsWith(`${f}/`));
      assert.ok(ok, `${p} is outside the allow-list ${JSON.stringify(files)}`);
      assert.ok(!/__tests__|\.test\.|\/bad-|\.fixture$/.test(p), `${p} is a test or failing fixture`);
    }
  });
}
