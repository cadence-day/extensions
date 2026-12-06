import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decide } from "./changeset-check.mjs";
import { guard } from "../release/guard.mjs";

const none = { added: [], changed: [], labels: [], headRef: "feat" };

test("source change without a changeset fails", () => {
  assert.equal(decide({ ...none, changed: ["packages/sdk/src/types.ts"] }).ok, false);
  assert.equal(decide({ ...none, changed: ["extensions/day-peek/src/index.tsx"] }).ok, false);
});
test("a changeset, the label, docs-only and the Version PR pass", () => {
  const src = ["packages/check/src/index.ts"];
  assert.ok(decide({ ...none, changed: src, added: [".changeset/brave-owls.md"] }).ok);
  assert.ok(decide({ ...none, changed: src, labels: ["no-changeset"] }).ok);
  assert.ok(decide({ ...none, changed: ["README.md", ".github/workflows/ci.yml"] }).ok);
  assert.ok(decide({ ...none, changed: src, headRef: "changeset-release/main" }).ok);
});
test("the changeset README alone is not a changeset", () => {
  assert.equal(decide({ ...none, changed: ["packages/sdk/src/a.ts"], added: [".changeset/README.md"] }).ok, false);
});

/** @param {string} version @param {string} [changeset] */
function fixture(version, changeset) {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  for (const d of ["sdk", "testing", "check"]) {
    mkdirSync(join(root, "packages", d), { recursive: true });
    writeFileSync(join(root, "packages", d, "package.json"), JSON.stringify({ name: `@cadence-day/extensions-${d}`, version, publishConfig: { access: "public", provenance: true } }));
  }
  mkdirSync(join(root, ".changeset"));
  if (changeset) writeFileSync(join(root, ".changeset", "x.md"), changeset);
  return root;
}
test("guard accepts 0.x and rejects 1.x or a major changeset", () => {
  assert.deepEqual(guard(fixture("0.1.0")), []);
  assert.ok(guard(fixture("1.0.0")).length > 0);
  assert.ok(guard(fixture("0.1.0", '---\n"@cadence-day/extensions-sdk": major\n---\nx\n')).some((p) => p.includes("major")));
});
test("guard passes on this repository", () => {
  assert.deepEqual(guard(resolve(import.meta.dirname, "../..")), []);
});
