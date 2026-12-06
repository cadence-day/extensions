#!/usr/bin/env node
// DCO check: every non-merge commit in BASE..HEAD carries a Signed-off-by
// trailer whose email matches the commit's author or committer.
// Usage: node scripts/ci/dco-check.mjs <base-sha> <head-sha>
// No network, no secrets, no third-party action.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SIGNOFF = /^Signed-off-by: (.+?) <([^<>\s]+@[^<>\s]+)>\s*$/gim;

/** @param {string} message @returns {{ name: string, email: string }[]} */
export function parseSignoffs(message) {
  return [...message.matchAll(SIGNOFF)].map((m) => ({ name: m[1] ?? "", email: (m[2] ?? "").toLowerCase() }));
}

/**
 * @param {{ authorEmail: string, committerEmail: string, message: string }} commit
 * @returns {string | null} a problem description, or null when the commit is signed off.
 */
export function problemWith(commit) {
  const signoffs = parseSignoffs(commit.message);
  if (signoffs.length === 0) return "no Signed-off-by trailer";
  const ok = new Set([commit.authorEmail.toLowerCase(), commit.committerEmail.toLowerCase()]);
  if (!signoffs.some((s) => ok.has(s.email))) return "Signed-off-by does not match the author or committer email";
  return null;
}

/** @param {string} base @param {string} head */
export function checkRange(base, head) {
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { encoding: "utf8" });
  const shas = git("rev-list", "--no-merges", `${base}..${head}`).split("\n").filter(Boolean);
  /** @type {{ sha: string, problem: string }[]} */
  const failures = [];
  for (const sha of shas) {
    // Format: author email NUL committer email NUL full message.
    const [authorEmail = "", committerEmail = "", ...rest] = git("show", "-s", "--format=%ae%x00%ce%x00%B", sha).split("\0");
    const problem = problemWith({ authorEmail: authorEmail.trim(), committerEmail: committerEmail.trim(), message: rest.join("\0") });
    if (problem) failures.push({ sha, problem });
  }
  return { checked: shas.length, failures };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [base, head] = process.argv.slice(2);
  if (!base || !head) {
    console.error("usage: dco-check.mjs <base-sha> <head-sha>");
    process.exit(2);
  }
  const { checked, failures } = checkRange(base, head);
  for (const f of failures) console.error(`DCO: ${f.sha.slice(0, 12)}: ${f.problem}`);
  if (failures.length > 0) {
    console.error(`\n${failures.length} of ${checked} commit(s) fail the DCO check. Amend with: git commit -s --amend (or git rebase --signoff). See CONTRIBUTING.md.`);
    process.exit(1);
  }
  console.log(`DCO ok: ${checked} commit(s) signed off.`);
}
