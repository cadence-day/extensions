/**
 * The wizard: flags first, questions for what the flags leave out (none with
 * --yes), one summary, then the files. Nothing is written before the last
 * answer, and nothing outside the target directory ever is.
 */
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { HELP, PACKAGE_MANAGERS, detectPackageManager, parseCli } from "./args.mjs";
import { BASE_CAPABILITY, CAPABILITIES, TEMPLATES, TEMPLATE_IDS, choiceProblems, engineFloor, withRequired } from "./catalogue.mjs";
import {
  AUTHOR_MAX, DISPLAY_NAME_MAX, SUMMARY_MAX, displayNameFor, nameProblem, packageNameFor, textProblem,
} from "./names.mjs";
import { InputClosed, createPrompter } from "./prompt.mjs";
import { installCommand, pinnedVersions, renderProject, runCommand } from "./render.mjs";
import { gitInit, gitUserName, insideExtensionsRepo, insideGitRepo, install, targetState, writeProject } from "./write.mjs";

export const DEFAULT_SUMMARY = "A Cadence extension.";

/** @returns {string} */
export function ownVersion() {
  return JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")).version;
}

class Refusal extends Error {}

/**
 * @param {string[]} argv
 * @param {{
 *   stdin: NodeJS.ReadableStream, stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream,
 *   env: Record<string, string | undefined>, cwd: string,
 * }} io
 * @returns {Promise<number>} the exit code: 0 done, 1 refused or failed, 2 usage error
 */
export async function main(argv, io) {
  const out = (/** @type {string} */ s) => void io.stdout.write(`${s}\n`);
  const err = (/** @type {string} */ s) => void io.stderr.write(`${s}\n`);
  const { options, errors } = parseCli(argv);
  if (errors.length) {
    for (const e of errors) err(`create-cadence-extension: ${e}`);
    err("Run with --help for the options.");
    return 2;
  }
  if (options.help) {
    out(HELP);
    return 0;
  }
  if (options.version) {
    out(ownVersion());
    return 0;
  }

  /** @type {string[]} */
  const usage = [];
  if (options.name !== undefined) {
    const p = nameProblem(options.name);
    if (p) usage.push(`name "${options.name}": ${p}`);
  } else if (options.yes) usage.push("a name is required with --yes: npx create-cadence-extension <name> --yes");
  if (options.template !== undefined && !TEMPLATE_IDS.includes(/** @type {never} */ (options.template))) {
    usage.push(`--template must be one of ${TEMPLATE_IDS.join(", ")}`);
  }
  if (options.capabilities !== undefined) {
    usage.push(...choiceProblems(/** @type {never} */ (options.template ?? "blank"), options.capabilities).map((p) => `--permissions: ${p}`));
  }
  for (const [flag, value, max] of /** @type {const} */ ([
    ["--display-name", options.displayName, DISPLAY_NAME_MAX], ["--description", options.description, SUMMARY_MAX], ["--author", options.author, AUTHOR_MAX],
  ])) {
    const p = value === undefined ? null : textProblem(value, max);
    if (p) usage.push(`${flag}: ${p}`);
  }
  if (usage.length) {
    for (const e of usage) err(`create-cadence-extension: ${e}`);
    return 2;
  }

  const prompter = options.yes ? null : createPrompter(io.stdin, io.stdout);
  try {
    if (prompter) out("\nCreate a Cadence extension. Enter accepts the value in brackets.\n");
    const id = options.name ?? (await /** @type {NonNullable<typeof prompter>} */ (prompter).text("Extension name (kebab-case, the manifest id)", { initial: "my-extension", validate: nameProblem }));
    const target = resolve(io.cwd, options.dir ?? id);
    const state = targetState(target);
    if (state === "not-a-directory") throw new Refusal(`${target} exists and is not a directory`);
    if (state === "non-empty" && !options.force) {
      const ok = prompter
        ? await prompter.confirm(`${target} is not empty. Write into it anyway? Files with the same names are overwritten`, false)
        : false;
      if (!ok) throw new Refusal(`${target} is not empty; nothing was written${prompter ? "" : " (pass --force to write into it)"}`);
    }
    const inRepo = insideExtensionsRepo(target);

    const displayName = options.displayName ?? (prompter
      ? await prompter.text("Display name (shown in the gallery)", { initial: displayNameFor(id), validate: (v) => textProblem(v, DISPLAY_NAME_MAX) })
      : displayNameFor(id));
    const summary = options.description ?? (prompter
      ? await prompter.text("Short description (one line)", { initial: DEFAULT_SUMMARY, validate: (v) => textProblem(v, SUMMARY_MAX) })
      : DEFAULT_SUMMARY);
    const gitName = gitUserName();
    const author = options.author ?? (prompter
      ? await prompter.text("Author name", { initial: gitName || undefined, validate: (v) => textProblem(v, AUTHOR_MAX) })
      : gitName || "Extension author");
    const template = /** @type {import("./catalogue.mjs").TemplateId} */ (options.template ?? (prompter
      ? await prompter.select("Template", TEMPLATES.map((t) => ({ value: t.id, label: t.title, hint: t.hint })), "blank")
      : "blank"));
    const ts = options.ts ?? (prompter ? await prompter.confirm("TypeScript?", true) : true);
    const capabilities = options.capabilities ?? (prompter
      ? await prompter.multiselect(
        template === "metric-card"
          ? "Capabilities to request besides health.hourly. Ask for the least you need"
          : `Capabilities to request (${BASE_CAPABILITY.id}, the hour itself, is always included). Ask for the least you need`,
        CAPABILITIES.map((c) => ({ value: c.id, label: c.id, hint: c.hint })),
        { validate: (v) => choiceProblems(template, v)[0] ?? null },
      )
      : []);
    const added = withRequired(template, capabilities).filter((c) => !capabilities.includes(c));
    if (added.length) out(`  The ${template} template also requests ${added.join(", ")}.`);
    const detected = detectPackageManager(io.env.npm_config_user_agent);
    const pm = options.pm ?? (prompter
      ? await prompter.select("Package manager", PACKAGE_MANAGERS.map((p) => ({ value: p, label: p })), detected)
      : detected);
    const inGit = insideGitRepo(target);
    const git = options.git ?? (inGit ? false : prompter ? await prompter.confirm("Initialise a git repository?", true) : true);
    const doInstall = options.install ?? (inRepo ? false : prompter ? await prompter.confirm(`Install dependencies now (${installCommand(pm)})?`, true) : true);

    const caps = withRequired(template, capabilities);
    out("");
    out(`  Directory   ${target}${inRepo ? "  (inside cadence-day/extensions)" : ""}`);
    out(`  Package     ${packageNameFor(id, inRepo)}  (manifest id ${id})`);
    out(`  Template    ${template}, ${ts ? "TypeScript" : "JavaScript"}, engine.sdk ^${engineFloor(template, caps)}`);
    out(`  Requests    ${[...(template === "metric-card" ? [] : [BASE_CAPABILITY.id]), ...caps].join(", ") || "nothing"}`);
    out(`  Then        ${[git ? "git init" : null, doInstall ? installCommand(pm) : null].filter(Boolean).join(", ") || "nothing else"}`);
    if (prompter && !(await prompter.confirm("Create it?", true))) throw new Refusal("cancelled; nothing was written");
    prompter?.close();

    const files = renderProject({ id, displayName, summary, author, template, ts, capabilities, pm, inRepo, versions: pinnedVersions() });
    const written = writeProject(target, files);
    out(`\nCreated ${written.length} files in ${target}`);
    if (git) out(gitInit(target) ? "Initialised a git repository." : "git init failed; skipped (is git installed?).");
    let installed = false;
    if (doInstall) {
      out(`Installing dependencies with ${pm} (the only network use)...`);
      installed = install(target, pm);
      if (!installed) err(`${installCommand(pm)} failed; run it yourself in ${target}.`);
    }
    const rel = relative(io.cwd, target) || ".";
    out("\nNext:");
    if (rel !== ".") out(`  cd ${rel}`);
    if (inRepo) out("  npm install           # at the repository root, to link the new workspace");
    else if (!installed) out(`  ${installCommand(pm)}`);
    out(`  ${runCommand(pm, "test")}`);
    out(`  ${runCommand(pm, "validate")}`);
    out("Edit manifest.json's reasons in your own words before you share it. README.md says how to submit it.");
    return 0;
  } catch (e) {
    prompter?.close();
    if (e instanceof Refusal || e instanceof InputClosed) {
      err(`create-cadence-extension: ${e.message}`);
      return 1;
    }
    throw e;
  }
}
