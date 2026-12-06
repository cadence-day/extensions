import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkRange, parseSignoffs, problemWith } from "./dco-check.mjs";

test("parses sign-off trailers", () => {
  assert.deepEqual(parseSignoffs("x\n\nSigned-off-by: A B <a@b.c>\n"), [{ name: "A B", email: "a@b.c" }]);
  assert.deepEqual(parseSignoffs("Signed-off-by: nobody"), []);
});

test("a commit without a trailer fails", () => {
  assert.match(problemWith({ authorEmail: "a@b.c", committerEmail: "a@b.c", message: "msg" }) ?? "", /no Signed-off-by/);
});

test("a sign-off by someone else fails", () => {
  const message = "msg\n\nSigned-off-by: Z <z@z.z>";
  assert.match(problemWith({ authorEmail: "a@b.c", committerEmail: "a@b.c", message }) ?? "", /does not match/);
});

test("a matching sign-off passes, case-insensitively", () => {
  const message = "msg\n\nSigned-off-by: A <A@B.C>";
  assert.equal(problemWith({ authorEmail: "a@b.c", committerEmail: "x@x.x", message }), null);
});

test("checkRange over a real repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "dco-"));
  const git = (/** @type {string[]} */ ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "T");
  git("config", "user.email", "t@example.com");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(dir, "f"), "1");
  git("add", "f");
  git("commit", "-q", "-m", "base");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(dir, "f"), "2");
  git("commit", "-q", "-a", "-s", "-m", "signed");
  writeFileSync(join(dir, "f"), "3");
  git("commit", "-q", "-a", "-m", "unsigned");
  const head = git("rev-parse", "HEAD");
  const prev = process.cwd();
  process.chdir(dir);
  try {
    const { checked, failures } = checkRange(base, head);
    assert.equal(checked, 2);
    assert.equal(failures.length, 1);
    assert.match(failures[0]?.problem ?? "", /no Signed-off-by/);
  } finally {
    process.chdir(prev);
  }
});
