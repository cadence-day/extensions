import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plan } from "./ext-checks.mjs";

const repo = () => mkdtempSync(join(tmpdir(), "ext-"));

test("no extension and no source: named stub, passes", () => {
  assert.equal(plan("scan", repo()).status, "stub");
});

test("an extension without the real package fails closed", () => {
  const r = repo();
  mkdirSync(join(r, "extensions", "calendar"), { recursive: true });
  for (const m of /** @type {const} */ (["manifest", "scan", "fake-host"])) assert.equal(plan(m, r).status, "fail");
});

test("with package source the real script runs", () => {
  const r = repo();
  mkdirSync(join(r, "packages", "check", "src"), { recursive: true });
  const p = plan("manifest", r);
  assert.equal(p.status, "run");
  assert.equal(p.script, "ext:manifest");
});
