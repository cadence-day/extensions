import { test } from "node:test";
import assert from "node:assert/strict";
import { validateManifest } from "@cadence-day/extensions-check";
import { displayNameFor, nameProblem, packageNameFor, textProblem } from "../src/names.mjs";

test("accepts what packages/check accepts as an id, and nothing else", () => {
  for (const ok of ["focus", "focus-timer", "a1", "day-2-peek"]) assert.equal(nameProblem(ok), null, ok);
  for (const bad of ["", " ", "Focus", "focus_timer", "-focus", "focus-", "focus--timer", "1focus", "@me/focus", "../focus", "focus timer", "x".repeat(51), 42]) {
    assert.notEqual(nameProblem(bad), null, String(bad));
  }
});

test("a name it accepts is a valid manifest id and an npm-safe package name", () => {
  const npmSafe = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
  for (const id of ["focus", "focus-timer", "a1", "x".repeat(50)]) {
    const ids = validateManifest({ id }, "1.6.0").filter((f) => f.path === "id");
    assert.deepEqual(ids, [], id);
    for (const inRepo of [false, true]) {
      const name = packageNameFor(id, inRepo);
      assert.match(name, npmSafe);
      assert.ok(name.length <= 214);
    }
  }
  assert.equal(packageNameFor("focus", true), "@cadence-day/ext-focus");
  assert.equal(packageNameFor("focus", false), "cadence-ext-focus");
});

test("display names and one-line text", () => {
  assert.equal(displayNameFor("focus-timer"), "Focus timer");
  assert.equal(displayNameFor("a"), "A");
  assert.equal(textProblem("Fine", 10), null);
  assert.notEqual(textProblem("", 10), null);
  assert.notEqual(textProblem("x".repeat(11), 10), null);
  assert.notEqual(textProblem("two\nlines", 20), null);
});
