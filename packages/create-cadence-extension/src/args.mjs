/**
 * Command-line flags. `node:util`'s parseArgs, no dependency. Every flag can
 * replace a wizard question; `--yes` takes the default for the rest.
 */
import { parseArgs } from "node:util";

export const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"];

/**
 * @typedef {{
 *   name?: string,
 *   displayName?: string,
 *   description?: string,
 *   author?: string,
 *   template?: string,
 *   ts?: boolean,
 *   capabilities?: string[],
 *   pm?: string,
 *   dir?: string,
 *   git?: boolean,
 *   install?: boolean,
 *   yes: boolean,
 *   force: boolean,
 *   help: boolean,
 *   version: boolean,
 * }} CliOptions
 */

const OPTIONS = /** @type {const} */ ({
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
  yes: { type: "boolean", short: "y" },
  force: { type: "boolean" },
  ts: { type: "boolean" },
  "no-ts": { type: "boolean" },
  "no-git": { type: "boolean" },
  "no-install": { type: "boolean" },
  template: { type: "string", short: "t" },
  permissions: { type: "string", short: "p" },
  capabilities: { type: "string" },
  pm: { type: "string" },
  dir: { type: "string", short: "d" },
  "display-name": { type: "string" },
  description: { type: "string" },
  author: { type: "string" },
});

/** @param {string} list */
const splitList = (list) => list.split(",").map((s) => s.trim()).filter(Boolean);

/**
 * @param {string[]} argv the arguments after the script name
 * @returns {{ options: CliOptions, errors: string[] }}
 */
export function parseCli(argv) {
  /** @type {string[]} */
  const errors = [];
  /** @type {CliOptions} */
  const options = { yes: false, force: false, help: false, version: false };
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    return { options, errors: [e instanceof Error ? e.message : String(e)] };
  }
  const v = parsed.values;
  options.help = v.help === true;
  options.version = v.version === true;
  options.yes = v.yes === true;
  options.force = v.force === true;
  if (v.ts && v["no-ts"]) errors.push("--ts and --no-ts contradict each other");
  else if (v.ts) options.ts = true;
  else if (v["no-ts"]) options.ts = false;
  if (v["no-git"]) options.git = false;
  if (v["no-install"]) options.install = false;
  if (v.template !== undefined) options.template = v.template;
  if (v.permissions !== undefined && v.capabilities !== undefined) errors.push("use --permissions or --capabilities, not both");
  const caps = v.permissions ?? v.capabilities;
  if (caps !== undefined) options.capabilities = caps === "none" ? [] : splitList(caps);
  if (v.pm !== undefined) {
    if (PACKAGE_MANAGERS.includes(v.pm)) options.pm = v.pm;
    else errors.push(`--pm must be one of ${PACKAGE_MANAGERS.join(", ")}`);
  }
  if (v.dir !== undefined) options.dir = v.dir;
  if (v["display-name"] !== undefined) options.displayName = v["display-name"];
  if (v.description !== undefined) options.description = v.description;
  if (v.author !== undefined) options.author = v.author;
  if (parsed.positionals.length > 1) errors.push(`one name only, got ${parsed.positionals.length}: ${parsed.positionals.join(" ")}`);
  if (parsed.positionals[0] !== undefined) options.name = parsed.positionals[0];
  return { options, errors };
}

/**
 * The package manager that ran us, from npm_config_user_agent
 * ("pnpm/9.1.0 npm/? node/v22.20.0 darwin arm64"); npm when unknown.
 * @param {string | undefined} userAgent
 */
export function detectPackageManager(userAgent) {
  const name = (userAgent ?? "").split(" ")[0]?.split("/")[0] ?? "";
  return PACKAGE_MANAGERS.includes(name) ? name : "npm";
}

export const HELP = `Usage: npx create-cadence-extension [name] [options]

Scaffold a Cadence extension: manifest, source, a passing starter test on the
fake host, README, Apache-2.0 LICENSE and scripts wired to the checker.
Without flags it asks; with --yes it takes the defaults for what you leave out.

Options
  -t, --template <id>        blank | widget | metric-card | preferences (default: blank)
  -p, --permissions <list>   capabilities to request, comma-separated, or "none" (default)
                             health.hourly, calendar.events, location.segments,
                             storage.kv, links.open (alias: --capabilities)
      --ts / --no-ts         TypeScript (default) or plain JavaScript
      --display-name <text>  the name the gallery shows (default: from the name)
      --description <text>   one-line summary (default: "A Cadence extension.")
      --author <name>        author name (default: git config user.name)
      --pm <name>            npm | pnpm | yarn | bun (default: the one that ran this)
  -d, --dir <path>           target directory (default: ./<name>)
      --no-git               skip git init
      --no-install           skip installing dependencies (the only network use)
  -y, --yes                  accept the defaults, ask nothing (needs a name)
      --force                write into a non-empty directory (needed with --yes)
  -h, --help                 this text
  -v, --version              the version

Examples
  npx create-cadence-extension focus-timer
  npx create-cadence-extension steps-card --template metric-card --yes
  npx create-cadence-extension agenda -t widget -p calendar.events --no-install -y

No telemetry. Nothing is written outside the target directory.`;
