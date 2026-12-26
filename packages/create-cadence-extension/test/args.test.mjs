import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPackageManager, parseCli } from "../src/args.mjs";

test("no arguments: nothing chosen, nothing forced", () => {
  const { options, errors } = parseCli([]);
  assert.deepEqual(errors, []);
  assert.deepEqual(options, { yes: false, force: false, help: false, version: false });
});

test("every flag maps to an answer", () => {
  const { options, errors } = parseCli([
    "focus-timer", "--template", "widget", "--no-ts", "--permissions", "calendar.events, storage.kv", "--pm", "pnpm",
    "--dir", "out/x", "--no-git", "--no-install", "--display-name", "Focus", "--description", "Time it", "--author", "Ada", "-y", "--force",
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(options, {
    name: "focus-timer", template: "widget", ts: false, capabilities: ["calendar.events", "storage.kv"], pm: "pnpm", dir: "out/x",
    git: false, install: false, displayName: "Focus", description: "Time it", author: "Ada", yes: true, force: true, help: false, version: false,
  });
});

test("short flags, --ts, --capabilities and \"none\"", () => {
  assert.deepEqual(parseCli(["-t", "blank", "-p", "none", "--ts"]).options, {
    template: "blank", capabilities: [], ts: true, yes: false, force: false, help: false, version: false,
  });
  assert.deepEqual(parseCli(["--capabilities", "links.open"]).options.capabilities, ["links.open"]);
  assert.equal(parseCli(["-h"]).options.help, true);
  assert.equal(parseCli(["-v"]).options.version, true);
});

test("contradictions and unknowns are errors, not guesses", () => {
  assert.match(parseCli(["--ts", "--no-ts"]).errors[0] ?? "", /contradict/);
  assert.match(parseCli(["-p", "a", "--capabilities", "b"]).errors[0] ?? "", /not both/);
  assert.match(parseCli(["--pm", "deno"]).errors[0] ?? "", /--pm must be one of/);
  assert.match(parseCli(["a", "b"]).errors[0] ?? "", /one name only/);
  assert.equal(parseCli(["--telemetry"]).errors.length, 1);
  assert.equal(parseCli(["--template"]).errors.length, 1);
});

test("the package manager comes from npm_config_user_agent, npm when unknown", () => {
  assert.equal(detectPackageManager("pnpm/9.1.0 npm/? node/v22.20.0 darwin arm64"), "pnpm");
  assert.equal(detectPackageManager("yarn/4.5.0 npm/? node/v22.20.0"), "yarn");
  assert.equal(detectPackageManager("bun/1.2.0 npm/? node/v22.6.0"), "bun");
  assert.equal(detectPackageManager("npm/11.6.2 node/v22.20.0"), "npm");
  assert.equal(detectPackageManager(undefined), "npm");
  assert.equal(detectPackageManager("deno/2.0"), "npm");
});
