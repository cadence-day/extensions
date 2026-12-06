// Fails a PR that changes package or extension source without a changeset.
//   node scripts/ci/changeset-check.mjs <base> <head>
// env: PR_LABELS (JSON array of label names), PR_HEAD_REF
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const NEEDS = /^(packages\/[^/]+\/(src|manifest\.schema\.json)|extensions\/[^/]+\/(src\/|manifest\.json))/;
const CHANGESET = /^\.changeset\/(?!README\.md$)[^/]+\.md$/;
export const ESCAPE_LABEL = "no-changeset";
export const VERSION_PR_REF = "changeset-release/main";

/**
 * @param {{ added: string[], changed: string[], labels: string[], headRef: string }} i
 * @returns {{ ok: boolean, message: string }}
 */
export function decide({ added, changed, labels, headRef }) {
  if (headRef === VERSION_PR_REF) return { ok: true, message: "Version packages PR: no changeset needed." };
  const touched = changed.filter((f) => NEEDS.test(f));
  if (touched.length === 0) return { ok: true, message: "No package or extension source changed." };
  if (added.some((f) => CHANGESET.test(f))) return { ok: true, message: "A changeset is present." };
  if (labels.includes(ESCAPE_LABEL)) return { ok: true, message: `Skipped by the "${ESCAPE_LABEL}" label.` };
  return {
    ok: false,
    message: `Source changed (${touched.slice(0, 5).join(", ")}${touched.length > 5 ? ", ..." : ""}) without a changeset.\nRun \`npm run changeset\` and commit the file, or ask a maintainer for the "${ESCAPE_LABEL}" label (docs or CI-only changes).`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [base, head] = process.argv.slice(2);
  const git = (/** @type {string[]} */ ...a) => execFileSync("git", a, { encoding: "utf8" }).split("\n").filter(Boolean);
  const range = `${base}...${head}`;
  const r = decide({
    added: git("diff", "--name-only", "--diff-filter=A", range),
    changed: git("diff", "--name-only", range),
    labels: JSON.parse(process.env.PR_LABELS || "[]"),
    headRef: process.env.PR_HEAD_REF ?? "",
  });
  console.log(r.message);
  process.exit(r.ok ? 0 : 1);
}
