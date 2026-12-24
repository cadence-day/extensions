/**
 * Strings come from the engine's `t` prop, which reads the manifest's
 * `locales` tables. The one key the extension builds itself is an `Empty`
 * reason, which the engine resolves under `ext.github.*`.
 */
import type { SdkFormat, SdkTranslate } from "@cadence-day/extensions-sdk";
import type en from "../locales/en.json";
import type { Pull, Repo, Work } from "./work.js";

export type MessageKey = keyof typeof en;

/** The full key the engine resolves for an `Empty` reason. */
export const reasonKey = (key: MessageKey): string => `ext.github.${key}`;

/**
 * What a not-ready state draws. Not connected (`unavailable.permission`) is a
 * quiet line pointing to Settings, never a sign-in prompt; `no-data` (offline,
 * a timeout) is "Can't reach GitHub right now". The engine owns the words for
 * `unavailable.reconnect` and `unavailable.disabled`.
 */
export function emptyReason(reason: string | undefined): string {
  if (reason === "unavailable.permission") return reasonKey("empty.notConnected");
  return !reason || reason === "no-data" ? reasonKey("empty.unreachable") : reason;
}

export const commitsText = (count: number, t: SdkTranslate): string => (count === 1 ? t("commits.one") : t("commits.other", { count }));

/** "4 commits · 1 merged · 1 reviewed": zero parts left out, "At least" where a limit was hit. */
export function totalsText(w: Work, t: SdkTranslate): string {
  const parts = (["merged", "opened", "reviewed"] as const).map((k) => [k, t(k, { count: w[k] })] as const);
  return ([["commits", commitsText(w.commits, t)], ...parts] as const)
    .filter(([k]) => w[k] > 0)
    .map(([k, text]) => (w.atLeast[k] ? t("atLeast", { count: text }) : text))
    .join(" · ");
}

/** A total that reads zero but may not be: it is left out of the line, so it is said beside it. */
export const hidesSome = (w: Work): boolean => (["commits", "merged", "opened", "reviewed"] as const).some((k) => w.atLeast[k] && w[k] === 0);

/** Whether **Hide private names** covers this repository: its name, its owner, its titles. */
export const isHidden = (r: Pick<Repo, "isPrivate">, hide: boolean): boolean => hide && r.isPrivate;
export const repoPath = (r: Repo, hide: boolean, t: SdkTranslate): string => (isHidden(r, hide) ? t("private.repo") : `${r.owner}/${r.name}`);

export const pullTitle = (p: Pull, hidden: boolean, t: SdkTranslate): string => (hidden ? t("private.pull") : (p.title ?? t("pull.untitled")));

/** "Pull request 412, Fix sync on reconnect, merged, opens GitHub": what VoiceOver reads for a row. */
export function pullLabel(p: Pull, hidden: boolean, t: SdkTranslate): string {
  const state = t(`stateSpoken.${p.state}`);
  if (hidden) return t(p.url ? "pull.labelPrivateLink" : "pull.labelPrivate", { state });
  return t(p.url ? "pull.labelLink" : "pull.label", { number: p.number, title: pullTitle(p, false, t), state });
}

/** "4 commits · 1 merged" for one repository: each pull request once, in its latest state. */
export function repoCounts(r: Repo, t: SdkTranslate): string {
  const pulls = (["merged", "opened", "reviewed"] as const).map((s) => [s, r.pulls.filter((p) => p.state === s).length] as const);
  return [...(r.commits.length ? [commitsText(r.commits.length, t)] : []), ...pulls.filter(([, n]) => n > 0).map(([s, count]) => t(s, { count }))].join(" · ");
}

export const stateAt = (p: Pull, format: SdkFormat, t: SdkTranslate): string => `${t(`state.${p.state}`)} · ${format.time(p.atMs)}`;
