/**
 * The `summary` widget (cadence-day/cadence-app#3030): the day's Linear stats
 * on the Log's day-complete footer. Pure aggregation first, then the widget
 * on the SDK's fake host and fake provider. Every issue, project, team and
 * token is synthetic: no call ever leaves the process.
 */
import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { isGraphqlQueryOnly } from "@cadence-day/extensions-sdk";
import { createFakeHost, type FakeProviderReply } from "@cadence-day/extensions-testing";
import linear, { SUMMARY_QUERY, parseSummaryIssues, summarize, summaryQuery } from "../src/index";
import { summaryFixtures } from "../src/fixtures";

const MIN = 60_000;
const H = 60 * MIN;
const DAY_START = new Date(2026, 0, 15).getTime();
const day = { startMs: DAY_START, endMs: DAY_START + 24 * H };
const NOW = day.endMs + 3 * H;
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

let n = 1;
const node = (
  startedMs: number | null,
  completedMs: number | null,
  o: { estimate?: number | null; project?: string | null; team?: string | null } = {},
) => ({
  identifier: `CAD-${n++}`,
  startedAt: iso(startedMs),
  completedAt: iso(completedMs),
  estimate: o.estimate === undefined ? 2 : o.estimate,
  project: o.project === null ? null : { name: o.project ?? "Sync" },
  team: o.team === null ? null : { name: o.team ?? "Core" },
});

describe("summarize (pure)", () => {
  it("counts issues completed in the day and sums their estimates as points", () => {
    const s = summarize(parseSummaryIssues([
      node(DAY_START - H, DAY_START + 9 * H, { estimate: 3 }),
      node(DAY_START + 10 * H, DAY_START + 11 * H, { estimate: 5 }),
      node(DAY_START + 12 * H, null, { estimate: 8 }),
    ]), day);
    expect(s.completed).toBe(2);
    expect(s.points).toBe(8);
    expect(s.started).toBe(1);
    expect(s.unestimated).toBe(0);
  });

  it("an issue with no estimate counts as closed, adds no points, and is counted as unestimated", () => {
    const s = summarize(parseSummaryIssues([node(null, DAY_START + H, { estimate: null })]), day);
    expect(s).toMatchObject({ completed: 1, points: 0, unestimated: 1 });
  });

  it("is half-open: an issue completed at the next midnight belongs to the next day", () => {
    const s = summarize(parseSummaryIssues([node(DAY_START, day.endMs)]), day);
    expect(s.completed).toBe(0);
    expect(s.started).toBe(1);
  });

  it("lists the projects and teams worked on, most issues first, then by name, at most three each", () => {
    const s = summarize(parseSummaryIssues([
      node(DAY_START + H, null, { project: "Web", team: "Growth" }),
      node(DAY_START + H, null, { project: "Sync", team: "Core" }),
      node(DAY_START + H, null, { project: "Sync", team: "Core" }),
      node(DAY_START + H, null, { project: "Api", team: "Core" }),
      node(DAY_START + H, null, { project: "Zed", team: "Core" }),
      node(DAY_START + H, null, { project: null, team: "Core" }),
    ]), day);
    expect(s.projects).toEqual({ names: ["Sync", "Api", "Web"], more: 1 });
    expect(s.teams).toEqual({ names: ["Core", "Growth"], more: 0 });
  });

  it("ignores issues outside the day, duplicates and malformed nodes", () => {
    const dup = node(DAY_START + H, null);
    const s = summarize(parseSummaryIssues([
      dup,
      dup,
      node(DAY_START - 2 * H, DAY_START - H),
      { identifier: "nope", startedAt: iso(DAY_START + H) },
      null,
      { ...node(DAY_START + H, null), estimate: "3" },
    ]), day);
    expect(s.started).toBe(2);
    expect(s.points).toBe(0);
  });

  it("is empty when nothing was started or completed", () => {
    expect(summarize([], day)).toMatchObject({ completed: 0, started: 0, points: 0 });
  });
});

describe("the summary query", () => {
  it("is one query-only POST with the day's bounds as variables, asking for estimate, project and team", () => {
    const q = summaryQuery(day);
    expect(q.capability).toBe("network.fetch");
    const body = (q.params as { body: { query: string; variables: { start: string; end: string } } }).body;
    expect(isGraphqlQueryOnly(body.query)).toBe(true);
    expect(body.query).toBe(SUMMARY_QUERY);
    expect(SUMMARY_QUERY).toMatch(/estimate/);
    expect(SUMMARY_QUERY).toMatch(/project \{ name \}/);
    expect(SUMMARY_QUERY).toMatch(/team \{ name \}/);
    expect(SUMMARY_QUERY).not.toMatch(/title|description|url/);
    expect(body.variables.start).toBe(new Date(day.startMs).toISOString());
    expect(body.variables.end).toBe(new Date(day.endMs).toISOString());
  });
});

type TNode = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<TNode | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as TNode | null;
};
/** The values and details the fake host's primitives were given (they draw props, not text). */
const texts = (t: TNode | null): string[] =>
  !t ? [] : [
    ...["value", "detail"].map((k) => (t.props as Record<string, unknown>)[k]).filter((v): v is string => typeof v === "string"),
    ...(t.children ?? []).flatMap((c) => (typeof c === "string" ? [] : texts(c as TNode))),
  ];

const ctx = { timesliceId: "day:2026-01-15", startMs: day.startMs, endMs: day.endMs, isCurrent: false, activityColor: null };
const reply = (nodes: unknown[]): FakeProviderReply => ({ status: 200, json: { data: { viewer: { assignedIssues: { nodes } } } } });

describe("summary widget on the fake host", () => {
  it("draws points, issues closed, started, projects and teams", async () => {
    const host = createFakeHost(linear, { now: NOW, provider: { respond: () => reply([
      node(DAY_START - H, DAY_START + 9 * H, { estimate: 3, project: "Sync", team: "Core" }),
      node(DAY_START + 10 * H, null, { estimate: 1, project: "Web", team: "Core" }),
    ]) } });
    const el = host.renderWidget("summary", { ctx });
    expect((el!.props as { state: unknown }).state).toMatchObject({ status: "ready" });
    const words = texts(await render(el));
    expect(words).toEqual(expect.arrayContaining(["3", "1", "Sync, Web", "Core"]));
  });

  it("is quietly empty with nothing done that day, and when not connected", async () => {
    const stateOf = (h: ReturnType<typeof createFakeHost>) => (h.renderWidget("summary", { ctx })!.props as { state: unknown }).state;
    const empty = createFakeHost(linear, { now: NOW, provider: { respond: () => reply([]) } });
    expect(stateOf(empty)).toMatchObject({ status: "empty" });
    const off = createFakeHost(linear, { now: NOW, provider: { connection: "disconnected", respond: () => reply([]) } });
    expect(stateOf(off)).toMatchObject({ status: "empty", reason: "unavailable.permission" });
  });

  it("has deterministic samples", () => {
    expect(summaryFixtures(4, "flow")).toEqual(summaryFixtures(4, "flow"));
    expect(summaryFixtures(4, "flow").status).toBe("ready");
  });
});
