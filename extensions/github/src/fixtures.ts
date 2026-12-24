/**
 * Synthetic work for sample mode (gallery previews, edit mode) and tests.
 * Invented names and numbers only: nothing here comes from a real account.
 */
import type { WidgetState } from "@cadence-day/extensions-sdk";
import type { Work } from "./work.js";

const MIN = 60_000;

/** 10:00 to 11:00 local on a fixed synthetic day (15 January 2026). */
export function sampleWork(): Work {
  const start = new Date(2026, 0, 15, 10, 0).getTime();
  const pull = (number: number, title: string, state: "merged" | "opened" | "reviewed", min: number) =>
    ({ number, title, state, url: `https://github.com/acme/app/pull/${number}`, atMs: start + min * MIN });
  const commit = (min: number, title: string) => ({ atMs: start + min * MIN, title });
  return {
    repos: [
      {
        owner: "acme", name: "app", isPrivate: true,
        commits: [commit(6, "Reconnect after a lost signal"), commit(19, "Add a test for the retry"), commit(34, "Explain the retry limit")],
        pulls: [pull(412, "Fix sync on reconnect", "merged", 48), pull(415, "Add retry to uploads", "reviewed", 55)],
      },
      { owner: "octo", name: "notes", isPrivate: false, commits: [commit(57, "Fix a typo")], pulls: [] },
    ],
    commits: 4, merged: 1, opened: 0, reviewed: 1,
    atLeast: { commits: false, merged: false, opened: false, reviewed: false },
    publicOnly: false,
  };
}

export const widgetFixtures = (): WidgetState<Work> => ({ status: "ready", data: sampleWork() });
export const detailFixtures = widgetFixtures;
