import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { defineExtension, type ExtensionDefinition, type WidgetState } from "@cadence-day/extensions-sdk";
import agendaExt from "../fixtures/day-agenda/src/index";
import {
  MAX_CALENDAR_EVENTS, MAX_PATH_POINTS, NO_DATA, createFakeHost, projectHealthHours, projectLocationSegments,
  type FakeCalendarEvent,
} from "../src/index";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** 09:00 to 10:00 local on a synthetic day; "now" is two days later, so seven days back stay in the past. */
const START = new Date(2026, 2, 10, 9, 0).getTime();
const END = START + 60 * MIN;
const NOW = new Date(2026, 2, 12, 15, 0).getTime();
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };
const ev = (fromMin: number, toMin: number, title: string, extra: Partial<FakeCalendarEvent> = {}): FakeCalendarEvent => ({
  startMs: START + fromMin * MIN, endMs: START + toMin * MIN, title, calendarColor: "#336699", ...extra,
});
const SOURCE: FakeCalendarEvent[] = [
  ev(-120, -60, "Before the hour"),
  ev(30, 90, "In the hour"),
  ev(-540, 900, "Holiday", { allDay: true }),
  ev(-DAY / MIN, -DAY / MIN + 30, "Yesterday"),
  ev(-6 * DAY / MIN, -6 * DAY / MIN + 30, "Six days back"),
  ev(-7 * DAY / MIN, -7 * DAY / MIN + 30, "Seven days back"),
];
const host = (o: Parameters<typeof createFakeHost>[1] = {}) =>
  createFakeHost(agendaExt, { now: NOW, sources: { calendarEvents: SOURCE }, ...o });

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const titles = (n: Node | null) => all(n, "sdk-Row").map((r) => (r.props as { title: string }).title);
const button = (n: Node | null, label: string) => all(n, "sdk-Button").find((b) => b.props.label === label)!.props;
const ready = <T,>(s: WidgetState<T>): T => {
  if (s.status !== "ready") throw new Error(`expected ready, got ${s.status}`);
  return s.data;
};

describe("engine projection (sources)", () => {
  it("a widget sees its fragment only: timed events, cut to the window, declared fields", async () => {
    const tree = await render(host().renderWidget("hour", { ctx }));
    expect(titles(tree)).toEqual(["In the hour"]);
    const row = all(tree, "sdk-Row")[0]!.props;
    expect(row.swatch).toBe("#336699");
  });

  it("projects only declared fields and caps events at 50", () => {
    const narrow = defineExtension({
      ...agendaExt,
      manifest: { ...agendaExt.manifest, capabilities: [{ ...agendaExt.manifest.capabilities[0]!, scope: { fields: ["time"], window: { kind: "day" } } }] },
    } as ExtensionDefinition);
    const many = Array.from({ length: 60 }, (_, i) => ev(i, i + 1, `E${i}`));
    const out = createFakeHost(narrow, { now: NOW, sources: { calendarEvents: many } })
      .resolve([{ capability: "calendar.events" }], { anchor: { startMs: START, endMs: END } })["calendar.events"] as object[];
    expect(out).toHaveLength(MAX_CALENDAR_EVENTS);
    expect(Object.keys(out[0]!).sort()).toEqual(["endMs", "startMs"]);
    expect(Object.isFrozen(out[0])).toBe(true);
  });

  it("answers an ungranted capability like no data", () => {
    expect(host({ granted: [] }).resolve([{ capability: "calendar.events" }])).toEqual({});
    expect(host({ granted: [] }).renderWidget("hour", { ctx })).toBeNull();
  });

  it("projects health rows: declared metrics only, one per hour, workouts rebuilt field by field", () => {
    const rows = projectHealthHours(
      [
        { metric: "steps", hourStartMs: START, value: 10, min: null, max: null, unit: "count" },
        { metric: "steps", hourStartMs: START, value: 99, min: null, max: null, unit: "count" },
        { metric: "heartRate", hourStartMs: START, value: 60, min: 50, max: 70, unit: "bpm" },
        { metric: "workouts", hourStartMs: START, value: 1, min: null, max: null, unit: "count", detail: '{"items":[{"type":"run","minutes":30,"km":5,"device":"x"}]}' },
        { metric: "steps", hourStartMs: END + 3_600_000, value: 1, min: null, max: null, unit: "count" },
      ],
      { startMs: START, endMs: END },
      { metrics: ["steps", "workouts"] },
    );
    expect(rows.map((r) => [r.metric, r.value])).toEqual([["steps", 10], ["workouts", 1]]);
    expect(rows[1]!.workouts).toEqual([{ type: "run", minutes: 30, km: 5 }]);
  });

  it("projects location segments: place drops the path, path is capped", () => {
    const seg = { kind: "journey" as const, startMs: START - 60 * MIN, endMs: null, centroid: { latitude: 1, longitude: 2 }, path: Array.from({ length: 250 }, (_, i) => ({ latitude: i, longitude: i })) };
    const span = { startMs: START, endMs: END };
    expect(projectLocationSegments([seg], span, { precision: "place" })[0]).toEqual({ kind: "journey", startMs: START, endMs: END, centroid: { latitude: 1, longitude: 2 } });
    const path = projectLocationSegments([seg], span, { precision: "path" })[0]!.path!;
    expect(path).toHaveLength(MAX_PATH_POINTS);
    expect([path[0]!.latitude, path.at(-1)!.latitude]).toEqual([0, 249]);
  });
});

describe("presses and the detail sheet", () => {
  it("the widget's Card press opens the detail sheet with its params", async () => {
    const h = host();
    const card = all(await render(h.renderWidget("hour", { ctx })), "sdk-Card")[0]!.props;
    const { outcome, detail } = h.pressWidget("hour", ctx, card.onPress);
    expect(outcome).toEqual({ kind: "openDetail", params: { dayOffset: 0 } });
    expect(detail!.params).toEqual({ dayOffset: 0 });
    expect(h.details).toEqual([detail]);
  });

  it("a tap on the card chrome opens the sheet with no params, when the widget has one", () => {
    const h = host();
    expect(h.pressWidget("hour", ctx).detail!.params).toBeUndefined();
    expect(h.pressWidget("hour", ctx, undefined, "sample")).toEqual({ outcome: { kind: "ignored" } });
  });

  it("the detail sheet resolves against detailWindow (the day), the widget against window", async () => {
    const d = host().openDetail({ context: ctx });
    expect(d.context).toMatchObject({ timesliceId: "t1", windowStartMs: START, windowEndMs: END });
    expect(ready(d.state as WidgetState<{ events: { title: string }[] }>).events.map((e) => e.title)).toEqual(["Before the hour", "In the hour"]);
    expect(titles(await render(d.element()))).toEqual(["Before the hour", "In the hour"]);
  });

  it("setParams presses step the day; the engine clamps dayOffset to seven days back and never after the anchor day", async () => {
    const d = host().openDetail({ context: ctx });
    expect(d.press(button(await render(d.element()), "Previous day").onPress)).toEqual({ kind: "setParams", params: { dayOffset: -1 } });
    expect(d.queries).toEqual([{ capability: "calendar.events", params: { dayOffset: -1 } }]);
    expect(titles(await render(d.element()))).toEqual(["Yesterday"]);

    d.press({ action: "setParams", params: { dayOffset: -6 } });
    expect(titles(await render(d.element()))).toEqual(["Six days back"]);
    // The fixture clamps its own request; the engine clamps whatever it is asked.
    expect(host().resolve([{ capability: "calendar.events", params: { dayOffset: -50 } }], { surface: "detail", anchor: { startMs: START, endMs: END } }))
      .toEqual({ "calendar.events": [expect.objectContaining({ title: "Six days back" })] });
    expect(host().resolve([{ capability: "calendar.events", params: { dayOffset: 3 } }], { surface: "detail", anchor: { startMs: START, endMs: END } }))
      .toEqual({ "calendar.events": [expect.objectContaining({ title: "Before the hour" }), expect.objectContaining({ title: "In the hour" })] });
    expect(d.history).toEqual([undefined, { dayOffset: -1 }, { dayOffset: -6 }]);
  });

  it("the component's own setParams re-resolves the same way", async () => {
    const d = host().openDetail({ context: ctx });
    (d.element().props as { setParams: (p: unknown) => void }).setParams({ dayOffset: -1 });
    expect(titles(await render(d.element()))).toEqual(["Yesterday"]);
  });

  it("refuses a press on the wrong surface or with non-JSON params, and records press-invalid", () => {
    const h = host();
    expect(h.pressWidget("hour", ctx, { action: "setParams", params: { dayOffset: -1 } }).outcome).toEqual({ kind: "invalid" });
    const d = h.openDetail({ context: ctx });
    expect(d.press({ action: "openDetail" })).toEqual({ kind: "invalid" });
    expect(d.press({ action: "setParams", params: () => 1 })).toEqual({ kind: "invalid" });
    expect(d.press({ action: "setParams", params: { at: new Date(0) } })).toEqual({ kind: "invalid" });
    expect(d.press({ action: "eval", params: {} })).toEqual({ kind: "invalid" });
    expect(h.issues).toEqual(["press-invalid", "press-invalid", "press-invalid", "press-invalid", "press-invalid"]);
    expect(d.history).toEqual([undefined]);
  });

  it("in sample mode renders fixtures and every press is a no-op", () => {
    const d = host().openDetail({ context: ctx, mode: "sample" });
    expect(d.state).toEqual({ status: "ready", data: { dayOffset: 0, dayStartMs: 0, events: [] } });
    expect(d.press({ action: "setParams", params: { dayOffset: -1 } })).toEqual({ kind: "ignored" });
    d.setParams({ dayOffset: -2 });
    expect(d.history).toEqual([undefined]);
  });

  it("opened with no fragment, the window is the hour before now", () => {
    const d = host().openDetail();
    expect(d.context).toMatchObject({ windowStartMs: NOW - 60 * MIN, windowEndMs: NOW });
    expect(d.context.timesliceId).toBeUndefined();
  });

  it("contains a throwing select as data-unexpected and the quiet state", () => {
    const broken = { ...agendaExt, detailSheet: { ...agendaExt.detailSheet!, select: () => { throw new Error("boom"); } } } as ExtensionDefinition;
    const h = createFakeHost(broken, { now: NOW, sources: { calendarEvents: SOURCE } });
    expect(h.openDetail({ context: ctx }).state).toEqual(NO_DATA);
    expect(h.issues).toEqual(["data-unexpected"]);
  });
});

describe("t", () => {
  it("resolves the user's locale, falls back to en, then to the key, and fills placeholders", async () => {
    const fr = host({ locale: "fr-FR" });
    expect(fr.t("widget.hour.count", { count: 2 })).toBe("2 événements cette heure-ci");
    expect(fr.t("detail.next")).toBe("Next day");
    expect(fr.t("missing.key")).toBe("missing.key");
    const card = all(await render(fr.renderWidget("hour", { ctx })), "sdk-Card")[0]!.props;
    expect(card.accessibilityLabel).toBe("1 événements cette heure-ci");
    expect(host().t("widget.hour.count", { count: 3 })).toBe("3 events this hour");
  });
});
