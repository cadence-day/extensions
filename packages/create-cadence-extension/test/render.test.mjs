import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CAPABILITY_IDS as CHECK_CAPABILITY_IDS, checkPackageJson, scanSources, validateManifest } from "@cadence-day/extensions-check";
import { OAUTH_PROVIDERS, SDK_VERSION } from "@cadence-day/extensions-sdk";
import {
  BASE_CAPABILITY, CAPABILITIES, CAPABILITY_IDS, TEMPLATE_IDS, choiceProblems, engineFloor, withRequired,
} from "../src/catalogue.mjs";
import { SDK_PACKAGES, TOOL_VERSIONS, outputPath, pinnedVersions, renderProject, renderText } from "../src/render.mjs";

const repo = join(import.meta.dirname, "..", "..", "..");
const readJson = (/** @type {string} */ p) => JSON.parse(readFileSync(join(repo, p), "utf8"));

/** @param {Partial<import("../src/render.mjs").Answers>} over @returns {import("../src/render.mjs").Answers} */
const answers = (over = {}) => ({
  id: "focus-timer", displayName: "Focus timer", summary: "Time your focus.", author: "Ada Lovelace", template: "blank", ts: true,
  capabilities: [], pm: "npm", inRepo: false, versions: pinnedVersions(), ...over,
});

/** Every subset of the pickable capabilities. @returns {string[][]} */
const subsets = () => CAPABILITY_IDS.reduce((acc, id) => [...acc, ...acc.map((s) => [...s, id])], /** @type {string[][]} */ ([[]]));

test("offers only capabilities the SDK defines, and never the provider ones", () => {
  for (const id of [BASE_CAPABILITY.id, ...CAPABILITY_IDS]) assert.ok(CHECK_CAPABILITY_IDS.includes(id), id);
  assert.ok(!CAPABILITY_IDS.includes("auth.oauth") && !CAPABILITY_IDS.includes("network.fetch"));
  assert.match(choiceProblems("blank", ["network.fetch"])[0] ?? "", /provider/);
  assert.match(choiceProblems("blank", ["telemetry.upload"])[0] ?? "", /unknown capability/);
  assert.match(choiceProblems(/** @type {never} */ ("settings-screen"), [])[0] ?? "", /unknown template/);
});

test("every template with every capability set: valid choices pass the checker, invalid ones are refused first", () => {
  let valid = 0;
  for (const template of TEMPLATE_IDS) {
    for (const caps of subsets()) {
      const problems = choiceProblems(template, caps);
      const all = withRequired(template, caps);
      const linksWithSensor = all.includes("links.open") && all.some((c) => ["health.hourly", "calendar.events", "location.segments"].includes(c));
      assert.equal(problems.length > 0, linksWithSensor, `${template} ${caps.join(",")}: ${problems.join("; ")}`);
      if (problems.length) continue;
      valid++;
      const files = renderProject(answers({ template, capabilities: caps }));
      const manifest = JSON.parse(files.get("manifest.json") ?? "");
      assert.deepEqual(validateManifest(manifest, SDK_VERSION, { providers: OAUTH_PROVIDERS }), [], `${template} ${caps.join(",")}`);
      assert.equal(manifest.engine.sdk, `^${engineFloor(template, all)}`);
      assert.deepEqual(JSON.parse(files.get("locales/en.json") ?? ""), manifest.locales.en);
      assert.deepEqual(checkPackageJson(JSON.parse(files.get("package.json") ?? "")), []);
    }
  }
  assert.ok(valid > 60, `only ${valid} valid combinations`);
});

test("the engine floor is the lowest SDK the manifest needs", () => {
  assert.equal(engineFloor("blank", []), "1.1.0");
  assert.equal(engineFloor("widget", ["calendar.events"]), "1.1.0");
  assert.equal(engineFloor("preferences", []), "1.3.0");
  assert.equal(engineFloor("metric-card", ["health.hourly"]), "1.3.0");
  assert.equal(engineFloor("blank", ["links.open"]), "1.5.0");
});

test("metric-card adds health.hourly, declares no code widget, and asks for nothing else", () => {
  const manifest = JSON.parse(renderProject(answers({ template: "metric-card" })).get("manifest.json") ?? "");
  assert.deepEqual(manifest.capabilities.map((/** @type {{ id: string }} */ c) => c.id), ["health.hourly"]);
  assert.deepEqual(manifest.widgets, []);
  assert.equal(manifest.timesliceMetrics[0].source.metric, "steps");
});

test("sources pass the source scan, in TypeScript and JavaScript, and no marker or placeholder survives", () => {
  for (const template of TEMPLATE_IDS) {
    for (const ts of [true, false]) {
      const files = renderProject(answers({ template, ts, capabilities: template === "metric-card" ? [] : ["calendar.events", "storage.kv"] }));
      const sources = [...files].filter(([p]) => p.startsWith("src/")).map(([path, text]) => ({ path, text }));
      assert.ok(sources.length > 0);
      assert.deepEqual(scanSources(sources), [], `${template} ts=${ts}`);
      for (const [path, text] of files) {
        assert.ok(!text.includes("/*TS*/") && !text.includes("/*/TS*/"), `${path} keeps a TS marker`);
        assert.ok(!/\{\{\w+\}\}/.test(text), `${path} keeps a placeholder`);
        if (!ts) {
          assert.ok(!/\.tsx?$/.test(path), `${path} is TypeScript in a JavaScript project`);
          if (/\.jsx?$/.test(path)) assert.ok(!/\bimport type\b|: (string|number|unknown)\b|\bas unknown as\b|\binterface \w/.test(text), `${path} keeps types`);
        }
      }
    }
  }
});

test("file layout per template", () => {
  const keys = (/** @type {Partial<import("../src/render.mjs").Answers>} */ o) => [...renderProject(answers(o)).keys()];
  const common = [".gitignore", "LICENSE", "README.md", "eslint.config.mjs", "locales/en.json", "manifest.json", "package.json", "scripts/validate.mjs", "tsconfig.build.json", "tsconfig.json"];
  assert.deepEqual(keys({ template: "widget" }).sort(), [...common, "__tests__/manifest.test.ts", "__tests__/widget.test.tsx", "src/detail.tsx", "src/fixtures.ts", "src/index.ts", "src/summary.ts", "src/widget.tsx"].sort());
  assert.deepEqual(keys({ template: "metric-card", ts: false }).sort(), [...common, "__tests__/card.test.js", "__tests__/manifest.test.js", "src/index.js"].sort());
  assert.ok(renderProject(answers()).get("LICENSE")?.startsWith(readFileSync(join(repo, "LICENSE"), "utf8").slice(0, 200)));
});

test("package.json: standalone is private; inside the repository it is @cadence-day/ext-<id>, public with provenance", () => {
  const alone = JSON.parse(renderProject(answers()).get("package.json") ?? "");
  assert.equal(alone.name, "cadence-ext-focus-timer");
  assert.equal(alone.private, true);
  assert.equal(alone.license, "Apache-2.0");
  for (const s of ["dev", "test", "typecheck", "lint", "validate", "build", "prepack"]) assert.ok(alone.scripts[s], s);
  assert.deepEqual(Object.keys(alone.dependencies), ["@cadence-day/extensions-sdk"]);
  const inRepo = JSON.parse(renderProject(answers({ inRepo: true })).get("package.json") ?? "");
  assert.equal(inRepo.name, "@cadence-day/ext-focus-timer");
  assert.equal(inRepo.private, false);
  assert.deepEqual(inRepo.publishConfig, { access: "public", provenance: true });
  assert.ok(inRepo.files.includes("manifest.json"));
  assert.equal(inRepo.scripts.prepack, undefined);
  assert.equal(JSON.parse(renderProject(answers({ inRepo: true })).get("tsconfig.json") ?? "").extends, "../../tsconfig.base.json");
});

test("pinned versions follow this repository's packages and tools", () => {
  const pins = pinnedVersions();
  for (const [name, dir] of [[SDK_PACKAGES[0], "sdk"], [SDK_PACKAGES[1], "testing"], [SDK_PACKAGES[2], "check"]]) {
    assert.equal(pins[name ?? ""], readJson(`packages/${dir}/package.json`).version, name);
  }
  const ranges = { ...readJson("package.json").devDependencies, ...readJson("extensions/calendar/package.json").devDependencies };
  for (const [name, range] of Object.entries(TOOL_VERSIONS)) assert.equal(range, ranges[name], name);
});

test("renderText: placeholders and TypeScript-only parts", () => {
  assert.equal(renderText("a {{x}} b", { x: "1" }, true), "a 1 b");
  assert.throws(() => renderText("{{missing}}", {}, true), /no value/);
  assert.equal(renderText("let x/*TS*/: number/*/TS*/ = 1;", {}, true), "let x: number = 1;");
  assert.equal(renderText("let x/*TS*/: number/*/TS*/ = 1;", {}, false), "let x = 1;");
  assert.equal(renderText("onPress={{ action: \"openDetail\" }}", {}, true), "onPress={{ action: \"openDetail\" }}");
  assert.equal(outputPath("src/widget.tsx.tpl", false), "src/widget.jsx");
  assert.equal(outputPath("src/summary.ts.tpl", true), "src/summary.ts");
  assert.equal(outputPath("gitignore.tpl", true), ".gitignore");
});

test("every capability declares a reason the consent screen accepts", () => {
  for (const c of [BASE_CAPABILITY, ...CAPABILITIES]) assert.ok(c.reason.length > 0 && c.reason.length <= 120, c.id);
});
