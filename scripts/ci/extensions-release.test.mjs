import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { guardExtensions } from "../release/guard.mjs";
import { syncManifestVersions } from "../release/sync-manifest-versions.mjs";
import { extensionDirs } from "./ext-checks.mjs";

const root = resolve(import.meta.dirname, "../..");

/**
 * @param {{ version?: string, manifestVersion?: string, fixed?: string[][], name?: string }} [o]
 */
function fixture(o = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ext-release-"));
  mkdirSync(join(dir, "extensions", "demo"), { recursive: true });
  mkdirSync(join(dir, ".changeset"));
  writeFileSync(join(dir, ".changeset", "config.json"), JSON.stringify({ fixed: o.fixed ?? [], linked: [] }));
  writeFileSync(
    join(dir, "extensions", "demo", "package.json"),
    JSON.stringify({
      name: o.name ?? "@cadence-day/ext-demo",
      version: o.version ?? "0.1.0",
      files: ["dist", "manifest.json"],
      publishConfig: { access: "public", provenance: true },
    }),
  );
  writeFileSync(
    join(dir, "extensions", "demo", "manifest.json"),
    `{\n  "contractVersion": 1,\n  "id": "demo",\n  "version": "${o.manifestVersion ?? "0.1.0"}",\n  "author": { "name": "x", "kind": "cadence" }\n}\n`,
  );
  return dir;
}

test("the release guard accepts this repository's extensions", () => {
  assert.deepEqual(guardExtensions(root), []);
});

test("an extension in the SDK's fixed group, misnamed, or with a stale manifest version is refused", () => {
  assert.deepEqual(guardExtensions(fixture()), []);
  assert.ok(guardExtensions(fixture({ fixed: [["@cadence-day/extensions-sdk", "@cadence-day/ext-demo"]] })).some((p) => p.includes("fixed or linked")));
  assert.ok(guardExtensions(fixture({ name: "ext-demo" })).some((p) => p.includes("must be named")));
  assert.ok(guardExtensions(fixture({ version: "0.2.0" })).some((p) => p.includes("manifest.json version")));
});

test("the Version packages step copies each package version into its manifest, keeping the layout", () => {
  const dir = fixture({ version: "0.2.0" });
  assert.deepEqual(syncManifestVersions(dir), ["demo"]);
  const text = readFileSync(join(dir, "extensions", "demo", "manifest.json"), "utf8");
  assert.equal(JSON.parse(text).version, "0.2.0");
  assert.ok(text.includes('"author": { "name": "x", "kind": "cadence" }'));
  assert.deepEqual(guardExtensions(dir), []);
  assert.deepEqual(syncManifestVersions(dir), []);
});

// Always-included files npm adds, plus each extension's `files` allow-list.
const ALWAYS = /^(package\.json|README(\.md)?|LICENSE|CHANGELOG(\.md)?)$/i;
for (const name of extensionDirs(root)) {
  test(`npm pack --dry-run of extensions/${name} lists only its files allow-list`, () => {
    const dir = resolve(root, "extensions", name);
    /** @type {{ files: string[], main: string }} */
    const { files, main } = JSON.parse(readFileSync(resolve(dir, "package.json"), "utf8"));
    const r = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const listed = JSON.parse(r.stdout)[0].files.map((/** @type {{ path: string }} */ f) => f.path);
    assert.ok(listed.includes(main.replace(/^\.\//, "")), "run `npm run build` first: dist is missing");
    for (const f of ["LICENSE", "README.md", "manifest.json"]) assert.ok(listed.includes(f), `${f} is not packed`);
    for (const p of listed) {
      const ok = ALWAYS.test(p) || files.some((f) => p === f || p.startsWith(`${f}/`));
      assert.ok(ok, `${p} is outside the allow-list ${JSON.stringify(files)}`);
      assert.ok(!/__tests__|\.test\./.test(p), `${p} is a test`);
    }
  });
}
