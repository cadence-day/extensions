/**
 * Answers in, files out: a pure function from the wizard's answers to the
 * project's files (path -> text). Nothing here touches the disk except reading
 * this package's own templates, so every template and capability combination
 * can be checked in tests without writing anything.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { BASE_CAPABILITY, CAPABILITIES, TEMPLATES, engineFloor, withRequired } from "./catalogue.mjs";
import { packageNameFor } from "./names.mjs";

const TEMPLATE_ROOT = join(import.meta.dirname, "..", "templates");

/**
 * @typedef {import("./catalogue.mjs").TemplateId} TemplateId
 * @typedef {{
 *   id: string,
 *   displayName: string,
 *   summary: string,
 *   author: string,
 *   template: TemplateId,
 *   ts: boolean,
 *   capabilities: string[],
 *   pm: string,
 *   inRepo: boolean,
 *   versions: Record<string, string>,
 * }} Answers
 */

/**
 * The versions a generated project depends on, besides the three
 * `@cadence-day/extensions-*` packages (which come from this package's own
 * devDependencies, kept current by Changesets). The same ranges as the
 * extensions repository's own packages; a test keeps them equal.
 */
export const TOOL_VERSIONS = {
  "@eslint/js": "^10.0.1",
  "@types/node": "^22.0.0",
  "@types/react": "^19.0.0",
  "@types/react-test-renderer": "^19.0.0",
  eslint: "^10.16.0",
  globals: "^16.0.0",
  react: "^19.0.0",
  "react-test-renderer": "^19.0.0",
  typescript: "^5.9.0",
  "typescript-eslint": "^8.74.0",
  vitest: "^5.1.2",
};
export const SDK_PACKAGES = ["@cadence-day/extensions-sdk", "@cadence-day/extensions-testing", "@cadence-day/extensions-check"];

/**
 * The `@cadence-day/extensions-*` versions this package pins, from its own
 * package.json (published with it).
 * @returns {Record<string, string>}
 */
export function pinnedVersions() {
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8"));
  return Object.fromEntries(SDK_PACKAGES.map((n) => [n, pkg.devDependencies[n]]));
}

/**
 * Template text to file text: `{{key}}` replaced from `vars` (an unknown key
 * throws, so a typo never ships), and the TypeScript-only parts between
 * `/*TS*\/` and `/*\/TS*\/` kept (markers dropped) or removed for JavaScript.
 * @param {string} text @param {Record<string, string>} vars @param {boolean} ts
 */
export function renderText(text, vars, ts) {
  const typed = text.replace(/\/\*TS\*\/([\s\S]*?)\/\*\/TS\*\//g, (_, inner) => (ts ? inner : ""));
  return typed.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) throw new Error(`template variable {{${key}}} has no value`);
    return vars[key] ?? "";
  });
}

/**
 * A template file's path in the project: `.tsx.tpl` becomes `.tsx` or `.jsx`,
 * `.ts.tpl` `.ts` or `.js`, `gitignore.tpl` `.gitignore`.
 * @param {string} path @param {boolean} ts
 */
export function outputPath(path, ts) {
  if (path === "gitignore.tpl") return ".gitignore";
  if (path.endsWith(".tsx.tpl")) return path.slice(0, -".tsx.tpl".length) + (ts ? ".tsx" : ".jsx");
  if (path.endsWith(".ts.tpl")) return path.slice(0, -".ts.tpl".length) + (ts ? ".ts" : ".js");
  return path.endsWith(".tpl") ? path.slice(0, -".tpl".length) : path;
}

/** @param {string} dir @returns {string[]} paths relative to dir, with "/" */
function listFiles(dir) {
  /** @param {string} d @returns {string[]} */
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  return walk(dir).map((f) => relative(dir, f).split(sep).join("/")).sort();
}

/** The icon the gallery shows (names the reference extensions already use). @param {string[]} caps */
function iconFor(caps) {
  if (caps.includes("health.hourly")) return "heartbeat";
  if (caps.includes("calendar.events")) return "calendar";
  if (caps.includes("location.segments")) return "map-trifold";
  return "list-checks";
}

/** @param {TemplateId} template @param {string} displayName @returns {Record<string, string>} */
function localesFor(template, displayName) {
  if (template === "metric-card") return {};
  /** @type {Record<string, string>} */
  const en = {
    "widget.main.title": displayName,
    "widget.main.description": "What this extension shows for the hour",
    "widget.main.label": `${displayName} for this hour`,
    "widget.main.hour": "{start} – {end}",
    "widget.main.rows": "{count} rows",
  };
  if (template === "widget") {
    Object.assign(en, {
      "detail.hour.title": "Details",
      "detail.hour.label": `${displayName} details`,
      "detail.hour.reads": "What was read",
      "detail.hour.nothing": "This extension reads nothing but the hour yet.",
    });
  }
  if (template === "preferences") en["preference.showReads"] = "Show what was read";
  return en;
}

/**
 * The manifest, in the order of the manifest schema's keys.
 * @param {Answers} a
 */
export function buildManifest(a) {
  const caps = withRequired(a.template, a.capabilities);
  const chosen = caps.map((id) => /** @type {import("./catalogue.mjs").Capability} */ (CAPABILITIES.find((c) => c.id === id)));
  const declared = a.template === "metric-card" ? chosen : [BASE_CAPABILITY, ...chosen];
  const withDetail = a.template === "widget";
  /** @type {Record<string, unknown>} */
  const m = {
    contractVersion: 1,
    id: a.id,
    name: a.displayName,
    summary: a.summary,
    icon: iconFor(caps),
    version: "0.1.0",
    // Always "community": a manifest never certifies itself; Cadence records that in the app.
    author: { name: a.author, kind: "community" },
    engine: { sdk: `^${engineFloor(a.template, caps)}` },
    platforms: ["ios"],
    capabilities: declared.map((c) => ({
      id: c.id,
      scope: withDetail && c.detailWindow ? { ...c.scope, detailWindow: c.detailWindow } : c.scope,
      reason: c.reason,
    })),
  };
  if (a.template === "preferences") {
    m.preferences = [{ key: "showReads", type: "boolean", default: true, labelKey: "preference.showReads" }];
  }
  const widget = { key: "main", titleKey: "widget.main.title", descriptionKey: "widget.main.description", sizes: ["flow"], defaultSize: "flow", requires: ["timeslice.context"] };
  m.widgets = a.template === "metric-card" ? [] : [withDetail ? { ...widget, hasDetail: true } : widget];
  if (withDetail) m.detailSheet = { key: "hour" };
  if (a.template === "metric-card") {
    m.timesliceMetrics = [{
      key: "steps",
      label: "Steps",
      description: "Steps you took in this hour, from Apple Health",
      kind: "count",
      unit: "steps",
      source: { type: "capability", id: "health.hourly", metric: "steps" },
      aggregate: "sum",
      renderer: "stat",
      sizes: ["square"],
      icon: "footprints",
      goodDirection: "up",
    }];
  }
  m.data = { items: chosen.flatMap((c) => (c.data ? [c.data] : [])) };
  m.locales = { en: localesFor(a.template, a.displayName) };
  return m;
}

/** @param {Answers} a */
export function buildPackageJson(a) {
  const v = a.versions;
  const name = packageNameFor(a.id, a.inRepo);
  /** @type {Record<string, unknown>} */
  const pkg = {
    name,
    version: "0.1.0",
    private: !a.inRepo,
    description: a.summary,
    license: "Apache-2.0",
  };
  if (a.inRepo) {
    pkg.repository = { type: "git", url: "git+https://github.com/cadence-day/extensions.git", directory: `extensions/${a.id}` };
  }
  Object.assign(pkg, {
    type: "module",
    main: "./dist/src/index.js",
    types: "./dist/src/index.d.ts",
    exports: {
      ".": { types: "./dist/src/index.d.ts", default: "./dist/src/index.js" },
      "./manifest.json": "./manifest.json",
      "./package.json": "./package.json",
    },
    files: ["dist", "src", "manifest.json", "locales"],
    engines: { node: ">=22.18" },
    scripts: {
      dev: "vitest",
      test: "vitest run",
      typecheck: "tsc --noEmit -p tsconfig.json",
      lint: "eslint .",
      validate: "node scripts/validate.mjs",
      prebuild: "node -e \"require('node:fs').rmSync('dist',{recursive:true,force:true})\"",
      build: "tsc -p tsconfig.build.json",
      ...(a.inRepo ? {} : { prepack: "npm run validate && npm run build" }),
    },
    dependencies: { "@cadence-day/extensions-sdk": v["@cadence-day/extensions-sdk"] },
    peerDependencies: { react: ">=18" },
    devDependencies: Object.fromEntries(
      Object.entries({
        ...TOOL_VERSIONS,
        "@cadence-day/extensions-check": v["@cadence-day/extensions-check"],
        "@cadence-day/extensions-testing": v["@cadence-day/extensions-testing"],
      }).sort(([x], [y]) => (x < y ? -1 : 1)),
    ),
  });
  if (a.inRepo) pkg.publishConfig = { access: "public", provenance: true };
  return pkg;
}

/** @param {Answers} a */
function tsconfigs(a) {
  const own = {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    lib: ["ES2022"],
    jsx: "react-jsx",
    strict: true,
    noUncheckedIndexedAccess: true,
    noImplicitOverride: true,
    verbatimModuleSyntax: true,
    isolatedModules: true,
    skipLibCheck: true,
    resolveJsonModule: true,
    noEmit: true,
  };
  const js = a.ts ? {} : { allowJs: true };
  const main = a.inRepo
    ? { extends: "../../tsconfig.base.json", compilerOptions: { types: ["node"], ...js }, include: ["src", "__tests__", "locales/*.json", "manifest.json"] }
    : { compilerOptions: { ...own, types: ["node"], ...js }, include: ["src", "__tests__", "locales/*.json", "manifest.json"] };
  const build = {
    extends: "./tsconfig.json",
    compilerOptions: { noEmit: false, outDir: "dist", rootDir: ".", declaration: true, sourceMap: false, types: [] },
    include: ["src"],
  };
  return { main, build };
}

/** @param {string} pm @param {string} script */
export function runCommand(pm, script) {
  if (pm === "npm") return script === "test" ? "npm test" : `npm run ${script}`;
  if (pm === "bun") return `bun run ${script}`;
  return `${pm} ${script}`;
}
/** @param {string} pm */
export function installCommand(pm) {
  return pm === "yarn" ? "yarn" : `${pm} install`;
}

/** The README's command block, comments aligned. @param {string} pm */
function developBlock(pm) {
  const rows = [
    [installCommand(pm), "once"],
    [runCommand(pm, "test"), "tests on the fake host (@cadence-day/extensions-testing)"],
    [runCommand(pm, "dev"), "the same tests, re-run on every change"],
    [runCommand(pm, "typecheck"), "tsc --noEmit"],
    [runCommand(pm, "lint"), "ESLint with the extensions \"never\" list"],
    [runCommand(pm, "validate"), "the extensions repository's checker: manifest, source scan, dependencies"],
    [runCommand(pm, "build"), "compiles to dist/"],
  ];
  const width = Math.max(...rows.map(([c]) => (c ?? "").length)) + 2;
  return rows.map(([c, note]) => `${(c ?? "").padEnd(width)}# ${note}`).join("\n");
}

/** @param {Answers} a @param {Record<string, unknown>} manifest */
function readmeVars(a, manifest) {
  const tpl = /** @type {import("./catalogue.mjs").Template} */ (TEMPLATES.find((t) => t.id === a.template));
  const caps = /** @type {{ id: string, scope: unknown, reason: string }[]} */ (manifest.capabilities);
  const table = caps.length === 0
    ? "Nothing yet: add capabilities to `manifest.json` as you need them."
    : ["| Capability | Scope | Why (shown to the user) |", "| --- | --- | --- |",
      ...caps.map((c) => `| \`${c.id}\` | \`${JSON.stringify(c.scope)}\` | ${c.reason} |`)].join("\n");
  const s = a.ts ? "ts" : "js";
  const x = a.ts ? "tsx" : "jsx";
  /** @type {string[]} */
  const layout = ["manifest.json        the manifest: capabilities, widgets, data, strings (npm run validate checks it)",
    "locales/en.json      English strings, the same table as manifest.locales.en"];
  if (a.template === "metric-card") {
    layout.push(`src/index.${s}         defineExtension: the manifest, no code widget (the card is data)`);
    layout.push(`__tests__/            the card on the fake host, and the manifest checks`);
  } else {
    layout.push(`src/index.${s}         defineExtension: manifest, widget${a.template === "widget" ? ", detail sheet" : ""}`);
    layout.push(`src/widget.${x}        the main widget`);
    if (a.template === "widget") layout.push(`src/detail.${x}        the detail sheet`);
    layout.push(`src/summary.${s}       pure logic: what to ask for, what to show`);
    layout.push(`src/fixtures.${s}      synthetic data for sample mode`);
    layout.push(`__tests__/            the widget on the fake host, and the manifest checks`);
  }
  layout.push("scripts/validate.mjs the checker from @cadence-day/extensions-check");
  const checks = "npm run lint && npm run typecheck && npm test && npm run check:manifest && npm run check:scan";
  const submitSteps = a.inRepo
    ? [`1. From the repository root: \`npm install\`, \`npm run build\`, then \`${checks}\`.`,
      "2. Add a changeset (`npm run changeset`, pick this package, `minor` for a new extension).",
      "3. Commit with a DCO sign-off (`git commit -s`) and open a pull request against `main`."].join("\n")
    : [`1. Fork [cadence-day/extensions](https://github.com/cadence-day/extensions) and, in your fork, run \`npx create-cadence-extension ${a.id} --dir extensions/${a.id} --template ${a.template}\`: inside the repository the package is named \`@cadence-day/ext-${a.id}\` and set up to publish from there. Copy your \`src/\`, \`__tests__/\`, \`locales/\` and \`manifest.json\` over it.`,
      `2. From the repository root: \`npm install\`, \`npm run build\`, then \`${checks}\`.`,
      "3. Add a changeset (`npm run changeset`), commit with a DCO sign-off (`git commit -s`) and open a pull request against `main`."].join("\n");
  return {
    displayName: a.displayName,
    summary: a.summary,
    id: a.id,
    packageName: packageNameFor(a.id, a.inRepo),
    templateTitle: tpl.title,
    templateBlurb: tpl.hint,
    engineSdk: String(/** @type {{ sdk: string }} */ (manifest.engine).sdk),
    capabilityTable: table,
    developBlock: developBlock(a.pm),
    runTest: runCommand(a.pm, "test"),
    runValidate: runCommand(a.pm, "validate"),
    runBuild: runCommand(a.pm, "build"),
    layout: layout.join("\n"),
    submitSteps,
  };
}

const json = (/** @type {unknown} */ v) => `${JSON.stringify(v, null, 2)}\n`;

/**
 * Every file of the project, path (with "/") to text, sorted by path.
 * @param {Answers} a
 * @returns {Map<string, string>}
 */
export function renderProject(a) {
  const manifest = buildManifest(a);
  const caps = withRequired(a.template, a.capabilities);
  const reads = caps.filter((id) => CAPABILITIES.find((c) => c.id === id)?.query);
  /** @type {Record<string, string>} */
  const vars = {
    id: a.id,
    displayName: a.displayName,
    summary: a.summary,
    jsx: a.ts ? ".js" : ".jsx",
    readsJson: JSON.stringify(reads),
  };
  /** @type {Map<string, string>} */
  const files = new Map();
  const shared = listFiles(join(TEMPLATE_ROOT, "shared")).filter(
    (p) => a.template !== "metric-card" || !p.startsWith("src/"),
  );
  for (const p of shared) {
    const raw = readFileSync(join(TEMPLATE_ROOT, "shared", p), "utf8");
    const out = outputPath(p, a.ts);
    if (out === "LICENSE") files.set(out, raw);
    else if (out === "README.md") files.set(out, renderText(raw, readmeVars(a, manifest), a.ts));
    else files.set(out, renderText(raw, vars, a.ts));
  }
  for (const p of listFiles(join(TEMPLATE_ROOT, a.template))) {
    files.set(outputPath(p, a.ts), renderText(readFileSync(join(TEMPLATE_ROOT, a.template, p), "utf8"), vars, a.ts));
  }
  const { main, build } = tsconfigs(a);
  files.set("manifest.json", json(manifest));
  files.set("locales/en.json", json(/** @type {{ en: unknown }} */ (manifest.locales).en));
  files.set("package.json", json(buildPackageJson(a)));
  files.set("tsconfig.json", json(main));
  files.set("tsconfig.build.json", json(build));
  return new Map([...files].sort(([x], [y]) => (x < y ? -1 : 1)));
}
