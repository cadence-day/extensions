/**
 * Names: the extension id (the manifest's `id`, kebab-case, as packages/check
 * requires), the npm package name it gets, and the defaults derived from it.
 */

/** packages/check's KEBAB: what `manifest.id` must match. */
export const ID_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const ID_MAX = 50;

/**
 * Why `name` cannot be an extension id, or null when it can.
 * @param {unknown} name
 * @returns {string | null}
 */
export function nameProblem(name) {
  if (typeof name !== "string" || name.trim() === "") return "a name is required";
  if (name.length > ID_MAX) return `at most ${ID_MAX} characters`;
  if (!ID_PATTERN.test(name)) {
    return "use kebab-case: lower-case letters and digits in words joined by single hyphens, starting with a letter (my-extension)";
  }
  return null;
}

/**
 * The npm package name, which npm accepts as is (lower case, URL-safe).
 * Inside the cadence-day/extensions repository every extension is
 * `@cadence-day/ext-<id>` (scripts/release/guard.mjs); anywhere else,
 * `cadence-ext-<id>`.
 * @param {string} id @param {boolean} inRepo
 */
export function packageNameFor(id, inRepo) {
  return inRepo ? `@cadence-day/ext-${id}` : `cadence-ext-${id}`;
}

/**
 * A display name from an id: "focus-timer" becomes "Focus timer".
 * @param {string} id
 */
export function displayNameFor(id) {
  const words = id.split("-").filter(Boolean).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Why a display name or summary cannot be used, or null. The manifest keeps
 * them as plain one-line strings.
 * @param {unknown} value @param {number} max
 * @returns {string | null}
 */
export function textProblem(value, max) {
  if (typeof value !== "string" || value.trim() === "") return "must not be empty";
  if (value.length > max) return `at most ${max} characters`;
  if ([...value].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) return "one line, no control characters";
  return null;
}
export const DISPLAY_NAME_MAX = 40;
export const SUMMARY_MAX = 120;
export const AUTHOR_MAX = 80;
