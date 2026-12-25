import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insideExtensionsRepo, safeJoin, targetState, writeProject } from "../src/write.mjs";

const scratch = () => mkdtempSync(join(tmpdir(), "cce-write-"));

test("targetState: missing, empty (a bare .git or .DS_Store counts as empty), non-empty, not a directory", () => {
  const root = scratch();
  try {
    assert.equal(targetState(join(root, "nope")), "missing");
    mkdirSync(join(root, "empty", ".git"), { recursive: true });
    writeFileSync(join(root, "empty", ".DS_Store"), "");
    assert.equal(targetState(join(root, "empty")), "empty");
    mkdirSync(join(root, "full"));
    writeFileSync(join(root, "full", "notes.txt"), "mine");
    assert.equal(targetState(join(root, "full")), "non-empty");
    assert.equal(targetState(join(root, "full", "notes.txt")), "not-a-directory");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("safeJoin refuses absolute paths, .. and symbolic links", () => {
  const root = scratch();
  try {
    assert.equal(safeJoin(root, "src/index.ts"), join(root, "src", "index.ts"));
    assert.throws(() => safeJoin(root, "/etc/passwd"), /absolute/);
    assert.throws(() => safeJoin(root, "../outside.txt"), /outside/);
    assert.throws(() => safeJoin(root, "src/../../outside.txt"), /outside/);
    assert.throws(() => safeJoin(root, "."), /outside/);
    const elsewhere = scratch();
    symlinkSync(elsewhere, join(root, "link"));
    assert.throws(() => safeJoin(root, "link/file.txt"), /symbolic link/);
    rmSync(elsewhere, { recursive: true, force: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("writeProject checks every path before writing any", () => {
  const root = scratch();
  try {
    const target = join(root, "ext");
    assert.throws(() => writeProject(target, new Map([["a.txt", "a"], ["../escape.txt", "x"]])), /outside/);
    assert.equal(existsSync(target), false);
    assert.equal(existsSync(join(root, "escape.txt")), false);
    assert.deepEqual(writeProject(target, new Map([["a.txt", "a"], ["deep/b.txt", "b"]])), ["a.txt", "deep/b.txt"]);
    assert.deepEqual(readdirSync(target).sort(), ["a.txt", "deep"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("insideExtensionsRepo: only extensions/<id> under a root package named cadence-extensions", () => {
  const root = scratch();
  try {
    mkdirSync(join(root, "extensions"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "cadence-extensions" }));
    assert.equal(insideExtensionsRepo(join(root, "extensions", "focus")), true);
    assert.equal(insideExtensionsRepo(join(root, "packages", "focus")), false);
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "something-else" }));
    assert.equal(insideExtensionsRepo(join(root, "extensions", "focus")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
