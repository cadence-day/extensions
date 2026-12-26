import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { main } from "../src/cli.mjs";

/** Runs the CLI in-process with `lines` piped on stdin. */
async function run(/** @type {string[]} */ argv, /** @type {string} */ cwd, /** @type {string[]} */ lines = []) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = "";
  let err = "";
  stdout.on("data", (d) => (out += d));
  stderr.on("data", (d) => (err += d));
  stdin.end(lines.map((l) => `${l}\n`).join(""));
  const code = await main(argv, { stdin, stdout, stderr, env: {}, cwd });
  return { code, out, err };
}
const scratch = () => mkdtempSync(join(tmpdir(), "cce-cli-"));
const pkgVersion = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")).version;

test("--help and --version", async () => {
  const help = await run(["--help"], tmpdir());
  assert.equal(help.code, 0);
  assert.match(help.out, /Usage: npx create-cadence-extension/);
  assert.match(help.out, /No telemetry/);
  const version = await run(["--version"], tmpdir());
  assert.equal(version.code, 0);
  assert.equal(version.out.trim(), pkgVersion);
});

test("usage errors exit 2 and write nothing", async () => {
  const cwd = scratch();
  try {
    assert.equal((await run(["--yes"], cwd)).code, 2);
    assert.match((await run(["Bad_Name", "--yes"], cwd)).err, /kebab-case/);
    assert.equal((await run(["x", "--template", "settings-screen", "--yes"], cwd)).code, 2);
    assert.match((await run(["x", "-p", "calendar.events,links.open", "--yes"], cwd)).err, /links.open may not be combined/);
    assert.match((await run(["x", "-p", "network.fetch", "--yes"], cwd)).err, /provider/);
    assert.equal((await run(["--bogus"], cwd)).code, 2);
    assert.deepEqual(readdirSync(cwd), []);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("--yes writes the default project, skipping git and install when told", async () => {
  const cwd = scratch();
  try {
    const r = await run(["focus-timer", "--yes", "--no-git", "--no-install", "--author", "Ada"], cwd);
    assert.equal(r.code, 0, r.err);
    const dir = join(cwd, "focus-timer");
    assert.equal(existsSync(join(dir, ".git")), false);
    assert.equal(existsSync(join(dir, "node_modules")), false);
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    assert.equal(manifest.id, "focus-timer");
    assert.deepEqual(manifest.author, { name: "Ada", kind: "community" });
    assert.deepEqual(manifest.capabilities.map((/** @type {{ id: string }} */ c) => c.id), ["timeslice.context"]);
    assert.ok(existsSync(join(dir, "src", "widget.tsx")));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("refuses a non-empty directory: --yes needs --force, the wizard asks (default no)", async () => {
  const cwd = scratch();
  try {
    const dir = join(cwd, "taken");
    mkdirSync(dir);
    writeFileSync(join(dir, "mine.txt"), "keep me");
    const refused = await run(["taken", "--yes", "--no-git", "--no-install"], cwd);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /not empty; nothing was written \(pass --force/);
    assert.deepEqual(readdirSync(dir), ["mine.txt"]);
    const declined = await run(["taken"], cwd, [""]);
    assert.equal(declined.code, 1);
    assert.deepEqual(readdirSync(dir), ["mine.txt"]);
    const forced = await run(["taken", "--yes", "--force", "--no-git", "--no-install", "--author", "Ada"], cwd);
    assert.equal(forced.code, 0, forced.err);
    assert.equal(readFileSync(join(dir, "mine.txt"), "utf8"), "keep me");
    assert.ok(existsSync(join(dir, "manifest.json")));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("the interactive wizard: answers on stdin, re-asks on a bad answer", async () => {
  const cwd = scratch();
  try {
    const answers = [
      "Not Valid", "day-peek", // name: re-asked
      "Day peek", "Peek at your day.", "Ada",
      "2", // template: widget
      "n", // TypeScript: no
      "calendar.events,links.open", "1, storage.kv", // capabilities: the conflict is re-asked
      "pnpm", // package manager
      "n", "n", // git, install
      "y", // create
    ];
    const r = await run([], cwd, answers);
    assert.equal(r.code, 0, r.err + r.out);
    assert.match(r.out, /use kebab-case/);
    assert.match(r.out, /links.open may not be combined/);
    const dir = join(cwd, "day-peek");
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    assert.deepEqual(manifest.capabilities.map((/** @type {{ id: string }} */ c) => c.id), ["timeslice.context", "health.hourly", "storage.kv"]);
    assert.deepEqual(manifest.detailSheet, { key: "hour" });
    assert.ok(existsSync(join(dir, "src", "detail.jsx")));
    assert.match(readFileSync(join(dir, "README.md"), "utf8"), /pnpm validate/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("input that ends early writes nothing", async () => {
  const cwd = scratch();
  try {
    const r = await run([], cwd, ["half-done", "Half done"]);
    assert.equal(r.code, 1);
    assert.match(r.err, /input closed before the wizard finished; nothing was written/);
    assert.deepEqual(readdirSync(cwd), []);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("declining the summary writes nothing", async () => {
  const cwd = scratch();
  try {
    const r = await run(["nope", "--no-git", "--no-install", "-t", "blank", "--ts", "-p", "none", "--pm", "npm", "--author", "Ada", "--display-name", "Nope", "--description", "No."], cwd, ["n"]);
    assert.equal(r.code, 1);
    assert.match(r.err, /cancelled/);
    assert.deepEqual(readdirSync(cwd), []);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
