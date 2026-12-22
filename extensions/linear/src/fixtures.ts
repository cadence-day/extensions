/**
 * Synthetic Linear issues for sample mode (gallery previews, edit mode) and
 * tests. Invented identifiers, titles, workspace and times only: nothing here
 * comes from a real Linear account.
 */
import type { WidgetSize, WidgetState } from "@cadence-day/extensions-sdk";
import { groupIssues, parseIssues, type Span, type WidgetData } from "./issues.js";
import { parseSummaryIssues, summarize, type Summary } from "./summary.js";

const MIN = 60_000;
/** An invented workspace slug: links in samples are never opened (sample mode ignores presses). */
export const SAMPLE_WORKSPACE = "example";
const TITLES = [
  "Sync the week view after sign-in",
  "Draft the onboarding copy",
  "Fix the timer drift on resume",
  "Review the export format",
  "Tidy the settings screen",
  "Cache the colour palette",
  "Write the release notes",
];

/** 09:00 to 10:00 local on a fixed synthetic day (15 January 2026). */
export function sampleFragment(): Span {
  const startMs = new Date(2026, 0, 15, 9, 0).getTime();
  return { startMs, endMs: startMs + 60 * MIN };
}

/** Linear's `nodes` for one invented issue. */
export function sampleNode(n: number, o: { startedMs?: number | null; completedMs?: number | null; title?: string } = {}): Record<string, unknown> {
  const identifier = `CAD-${n}`;
  return {
    identifier,
    title: o.title ?? TITLES[n % TITLES.length],
    url: `https://linear.app/${SAMPLE_WORKSPACE}/issue/${identifier.toLowerCase()}/sample`,
    startedAt: o.startedMs == null ? null : new Date(o.startedMs).toISOString(),
    completedAt: o.completedMs == null ? null : new Date(o.completedMs).toISOString(),
  };
}

/** `started` issues started in the fragment and `completed` completed in it (started the day before), ten minutes apart. */
export function sampleNodes(started: number, completed: number, fragment: Span = sampleFragment()): Record<string, unknown>[] {
  return [
    ...Array.from({ length: started }, (_, i) => sampleNode(100 + i, { startedMs: fragment.startMs + i * 5 * MIN })),
    ...Array.from({ length: completed }, (_, i) => sampleNode(200 + i, { startedMs: fragment.startMs - 24 * 60 * MIN, completedMs: fragment.startMs + i * 5 * MIN })),
  ];
}

/** One to three started and zero to six completed, chosen by the seed, so some samples show "+N more". */
export function widgetFixtures(seed: number, _size: WidgetSize): WidgetState<WidgetData> {
  void _size; // one layout: the widget is flow only
  const s = Math.abs(Math.trunc(seed));
  return { status: "ready", data: groupIssues(parseIssues(sampleNodes(1 + (s % 3), s % 7)), sampleFragment()) };
}

const SAMPLE_PROJECTS = ["Onboarding", "Sync", "Website"];
const SAMPLE_TEAMS = ["Core", "Growth"];

/** A synthetic day of the `summary` widget: one to four closed, zero to two started, invented projects and teams. */
export function summaryFixtures(seed: number, _size: WidgetSize): WidgetState<Summary> {
  void _size; // one layout: the widget is flow only
  const s = Math.abs(Math.trunc(seed));
  const day = { startMs: new Date(2026, 0, 15).getTime(), endMs: new Date(2026, 0, 16).getTime() };
  const at = (h: number) => new Date(day.startMs + h * 60 * MIN).toISOString();
  const nodes = Array.from({ length: 1 + (s % 4) + (s % 3) }, (_, i) => ({
    identifier: `CAD-${300 + i}`,
    startedAt: at(9 + i),
    completedAt: i <= s % 4 ? at(10 + i) : null,
    estimate: [1, 2, 3, 5][(s + i) % 4],
    project: { name: SAMPLE_PROJECTS[(s + i) % SAMPLE_PROJECTS.length] },
    team: { name: SAMPLE_TEAMS[(s + i) % SAMPLE_TEAMS.length] },
  }));
  return { status: "ready", data: summarize(parseSummaryIssues(nodes), day) };
}
