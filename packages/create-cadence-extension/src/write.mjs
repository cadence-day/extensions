/**
 * The only module that writes. Every path is resolved and checked to stay
 * inside the target directory before anything is written; an existing
 * symbolic link is never written through. Git and the package manager run
 * only when the user chose them, with the target as their working directory.
 */
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/**
 * What is at the target: missing, an empty directory, a non-empty one, or
 * something that is not a directory.
 * @param {string} dir
 * @returns {"missing" | "empty" | "non-empty" | "not-a-directory"}
 */
export function targetState(dir) {
  if (!existsSync(dir)) return "missing";
  if (!lstatSync(dir).isDirectory()) return "not-a-directory";
  // A fresh `git init` or an OS file alone does not count as content.
  const ignorable = new Set([".git", ".DS_Store", "Thumbs.db"]);
  return readdirSync(dir).some((n) => !ignorable.has(n)) ? "non-empty" : "empty";
}

/**
 * The absolute path of `rel` inside `root`, or an error when it would leave
 * it (absolute, `..`, or through an existing symbolic link).
 * @param {string} root absolute @param {string} rel
 */
export function safeJoin(root, rel) {
  if (isAbsolute(rel)) throw new Error(`refusing an absolute path: ${rel}`);
  const full = resolve(root, rel);
  const back = relative(root, full);
  if (back === "" || back.startsWith("..") || isAbsolute(back)) throw new Error(`refusing a path outside the target: ${rel}`);
  let at = root;
  for (const part of back.split(sep)) {
    at = join(at, part);
    if (existsSync(at) && lstatSync(at).isSymbolicLink()) throw new Error(`refusing to write through a symbolic link: ${relative(root, at)}`);
  }
  return full;
}

/**
 * Writes every file under `root`, creating directories as needed.
 * @param {string} root absolute @param {Map<string, string>} files
 * @returns {string[]} the paths written
 */
export function writeProject(root, files) {
  // Check every path first: a refusal writes nothing.
  const targets = [...files].map(([rel, text]) => /** @type {const} */ ([safeJoin(root, rel), text]));
  mkdirSync(root, { recursive: true });
  for (const [full, text] of targets) {
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return [...files.keys()];
}

/**
 * Whether `dir` is inside a git work tree already (a `.git` in it or above).
 * Reads only.
 * @param {string} dir absolute
 */
export function insideGitRepo(dir) {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return true;
    if (dirname(d) === d) return false;
  }
}

/**
 * Whether `dir` is `<repo>/extensions/<id>` in a checkout of
 * cadence-day/extensions: the root package.json there is named
 * "cadence-extensions". Reads only.
 * @param {string} dir absolute
 */
export function insideExtensionsRepo(dir) {
  const parent = dirname(dir);
  if (parent.split(sep).pop() !== "extensions") return false;
  const pkg = join(dirname(parent), "package.json");
  if (!existsSync(pkg)) return false;
  try {
    return JSON.parse(readFileSync(pkg, "utf8")).name === "cadence-extensions";
  } catch {
    return false;
  }
}

/**
 * `git init` in the target (branch main where git supports it).
 * @param {string} dir @returns {boolean}
 */
export function gitInit(dir) {
  const withMain = spawnSync("git", ["init", "--quiet", "--initial-branch=main"], { cwd: dir, stdio: "ignore" });
  if (withMain.status === 0) return true;
  return spawnSync("git", ["init", "--quiet"], { cwd: dir, stdio: "ignore" }).status === 0;
}

/**
 * Installs dependencies with the chosen package manager, output shown. The
 * only network use, and only when the user chose it.
 * @param {string} dir @param {string} pm @returns {boolean}
 */
export function install(dir, pm) {
  const r = spawnSync(pm, ["install"], { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
  return r.status === 0;
}

/** git config user.name, for the author default; "" when unset. Reads only. */
export function gitUserName() {
  const r = spawnSync("git", ["config", "user.name"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "";
}
