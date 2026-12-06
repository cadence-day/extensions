import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import { createElement, type ReactElement } from "react";
import type { DetailContext, ExtensionDetailSheet, WidgetState } from "@cadence-day/extensions-sdk";
import { createFakeHost, fakeFormat } from "@cadence-day/extensions-testing";
import calendar, { MIN_DAY_OFFSET, stepDay } from "../src/index";
import type { AgendaData, CalendarEventRow } from "../src/events";
import { sampleEvents, sampleFragment } from "../src/fixtures";

const MIN = 60_000;
/** 09:00 to 10:00 local, so day boundaries hold in any time zone. */
const START = new Date(2026, 2, 10, 9, 0).getTime();
const END = START + 60 * MIN;
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };
const at = (fromMin: number, toMin: number, title = `Event ${fromMin}`): CalendarEventRow => ({
  startMs: START + fromMin * MIN,
  endMs: START + toMin * MIN,
  title,
  calendarColor: "#336699",
});
const time = (fromMin: number, toMin: number) => `${fakeFormat.time(START + fromMin * MIN)} – ${fakeFormat.time(START + toMin * MIN)}`;

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => {
    r = create(el);
  });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const text = (n: Node) => (n.children ?? []).filter((c): c is string => typeof c === "string").join("");
const rows = (n: Node | null) => all(n, "sdk-Row").map((r) => r.props as { title: string; detail?: string; color?: string });

const widget = (events: CalendarEventRow[] | undefined) =>
  render(createFakeHost(calendar, { data: events === undefined ? {} : { "calendar.events": events } }).renderWidget("calendar", { ctx }));

describe("calendar widget", () => {
  it("is quiet on an empty day", async () => {
    const empty = { type: "sdk-Empty", props: { reasonKey: "ext.calendar.empty.noEvents" } };
    expect(await widget([])).toMatchObject(empty);
    // The engine never calls select when nothing came back: its own quiet state.
    expect(await widget(undefined)).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
  });

  it("keeps the events that overlap the fragment, half-open at both edges", async () => {
    const tree = await widget([
      at(-60, 0, "Ends at the start"),
      at(60, 90, "Starts at the end"),
      at(-60, 1, "Ends one minute in"),
      at(59, 120, "Starts one minute before the end"),
      at(-30, 90, "Spans the hour"),
    ]);
    expect(rows(tree).map((r) => r.title)).toEqual(["Ends one minute in", "Spans the hour", "Starts one minute before the end"]);
    expect(rows(tree)[0]?.detail).toBe(time(-60, 1));
  });

  it("caps at three in start order and says how many more", async () => {
    const tree = await widget([at(40, 50, "E"), at(0, 10, "A"), at(30, 40, "D"), at(10, 20, "B"), at(20, 30, "C")]);
    expect(rows(tree).map((r) => r.title)).toEqual(["A", "B", "C"]);
    expect(all(tree, "sdk-Text").map(text)).toEqual(["+2 more"]);
    expect(all(tree, "sdk-List")[0]?.props).toMatchObject({ limit: 3 });
  });

  it("shows no '+N more' at exactly three", async () => {
    const tree = await widget([at(0, 10, "A"), at(10, 20, "B"), at(20, 30, "C")]);
    expect(rows(tree)).toHaveLength(3);
    expect(all(tree, "sdk-Text")).toEqual([]);
  });

  it("excludes all-day events and rows without a time", async () => {
    const allDay = { ...at(-540, 900, "Holiday"), allDay: true };
    const untimed = { title: "No time field" } as CalendarEventRow;
    const tree = await widget([allDay, untimed, at(15, 45, "Timed")]);
    expect(rows(tree).map((r) => r.title)).toEqual(["Timed"]);
    expect(await widget([allDay, untimed])).toMatchObject({ type: "sdk-Empty" });
  });

  it("shows a dash for a missing or blank title, as the hour rows do", async () => {
    const tree = await widget([{ ...at(0, 30), title: "   " }, { startMs: START, endMs: END }]);
    expect(rows(tree).map((r) => r.title)).toEqual(["—", "—"]);
  });

  it("is absent when calendar.events is not granted", () => {
    expect(createFakeHost(calendar, { granted: [], data: { "calendar.events": [at(0, 30)] } }).renderWidget("calendar", { ctx })).toBeNull();
  });

  it("renders sample mode from synthetic fixtures, some with '+N more'", async () => {
    const host = createFakeHost(calendar, { data: {} });
    const one = await render(host.renderWidget("calendar", { ctx, mode: "sample", seed: 5 }));
    expect(rows(one)).toHaveLength(1);
    const five = await render(host.renderWidget("calendar", { ctx, mode: "sample", seed: 4 }));
    expect(rows(five)).toHaveLength(3);
    expect(all(five, "sdk-Text").map(text)).toEqual(["+2 more"]);
  });
});

/** What the W2 host does for a detail sheet: request, resolve through the fake host, select, render. */
const sheet = calendar.detailSheet as ExtensionDetailSheet<AgendaData, unknown>;
const dctx: DetailContext = { timesliceId: "t1", windowStartMs: START, windowEndMs: END, locale: "en", timeZone: "UTC" };
async function agenda(events: CalendarEventRow[] | undefined, params?: unknown) {
  const host = createFakeHost(calendar, { data: events === undefined ? {} : { "calendar.events": events } });
  const queries = sheet.request(params, dctx);
  const state = sheet.select(host.resolve(queries), dctx, params);
  const tree = await render(
    createElement(sheet.Component, { state, params, setParams: () => {}, mode: "live", ui: host.ui, format: fakeFormat, t: host.t, close: () => {} }),
  );
  return { queries, state, tree };
}
const ready = (s: WidgetState<AgendaData>) => {
  if (s.status !== "ready") throw new Error(`expected ready, got ${s.status}`);
  return s.data;
};
const DAY = 24 * 60;

describe("agenda detail sheet", () => {
  it("lists the fragment's day, marks the fragment's events, and leaves other days out", async () => {
    const { state, tree } = await agenda([at(-120, -60, "Before"), at(30, 90, "In the hour"), at(DAY, DAY + 30, "Tomorrow"), at(-DAY, -DAY + 30, "Yesterday")]);
    expect(ready(state).dayStartMs).toBe(new Date(2026, 2, 10).getTime());
    expect(rows(tree)).toEqual([
      { title: "Before", detail: time(-120, -60), swatch: "#336699" },
      { title: "In the hour", detail: `${time(30, 90)} · This hour`, color: "accent", swatch: "#336699" },
    ]);
    expect(all(tree, "sdk-List")[0]?.props).toMatchObject({ limit: 2 });
  });

  it("says so on a day without events, and is empty when the capability returned nothing", async () => {
    const { tree } = await agenda([]);
    expect(all(tree, "sdk-Text").map(text)).toContain("No events on this day");
    expect((await agenda(undefined)).tree).toMatchObject({ type: "sdk-Empty" });
  });

  it("excludes all-day events from the agenda", async () => {
    const { state } = await agenda([{ ...at(-540, 900, "Holiday"), allDay: true }, at(0, 15, "Timed")]);
    expect(ready(state).events.map((e) => e.title)).toEqual(["Timed"]);
  });

  it("steps the day with setParams and asks the engine for that day", async () => {
    const back = stepDay(undefined, -1);
    expect(back).toEqual({ dayOffset: -1 });
    const { queries, state } = await agenda([at(-DAY, -DAY + 30, "Yesterday"), at(0, 30, "Today")], back);
    expect(queries).toEqual([{ capability: "calendar.events", params: { dayOffset: -1 } }]);
    expect(ready(state)).toMatchObject({ dayStartMs: new Date(2026, 2, 9).getTime(), dayOffset: -1, canStepBack: true, canStepForward: true });
    expect(ready(state).events).toMatchObject([{ title: "Yesterday", inFragment: false }]);
  });

  it("clamps at the window bounds: never after the fragment's day, at most seven days back", async () => {
    expect(stepDay({ dayOffset: 0 }, 1)).toEqual({ dayOffset: 0 });
    let p: unknown = undefined;
    for (let i = 0; i < 10; i++) p = stepDay(p, -1);
    expect(p).toEqual({ dayOffset: MIN_DAY_OFFSET });
    expect(MIN_DAY_OFFSET).toBe(-6);

    const first = ready((await agenda([], undefined)).state);
    expect(first).toMatchObject({ dayOffset: 0, canStepBack: true, canStepForward: false });
    const last = await agenda([], { dayOffset: -6 });
    expect(ready(last.state)).toMatchObject({ dayOffset: -6, canStepBack: false, canStepForward: true });

    for (const [asked, got] of [[-50, -6], [3, 0], [-2.7, -2], [Number.NaN, 0], ["-1", 0]] as const) {
      const r = await agenda([], { dayOffset: asked });
      expect(r.queries[0]?.params).toEqual({ dayOffset: got });
      expect(ready(r.state).dayOffset).toBe(got);
    }
  });

  it("renders sample mode from synthetic fixtures", async () => {
    const host = createFakeHost(calendar, { data: {} });
    const state = sheet.fixtures(3);
    const tree = await render(
      createElement(sheet.Component, { state, params: undefined, setParams: () => {}, mode: "sample", ui: host.ui, format: fakeFormat, t: host.t, close: () => {} }),
    );
    expect(rows(tree).filter((r) => r.color === "accent")).toHaveLength(4);
    expect(ready(state).dayStartMs).toBe(new Date(2026, 0, 15).getTime());
  });
});

describe("fixtures", () => {
  it("are synthetic and deterministic", () => {
    expect(sampleEvents(2)).toEqual(sampleEvents(2));
    expect(sampleEvents(2).every((e) => e.startMs! < e.endMs!)).toBe(true);
    expect(sampleFragment().endMs - sampleFragment().startMs).toBe(60 * MIN);
  });
});

describe("on the engine rules (SDK 1.1.0)", () => {
  const NOW = new Date(2026, 2, 12, 15, 0).getTime();
  const src = [
    { ...at(-120, -60, "Before"), title: "Before" },
    { ...at(30, 90, "In the hour"), title: "In the hour" },
    { ...at(-540, 900, "Holiday"), title: "Holiday", allDay: true },
    { ...at(-DAY, -DAY + 30, "Yesterday"), title: "Yesterday" },
  ] as { startMs: number; endMs: number; title: string; calendarColor: string; allDay?: boolean }[];
  const h = () => createFakeHost(calendar, { now: NOW, sources: { calendarEvents: src } });

  it("the widget sees the fragment only and draws each calendar's colour", async () => {
    const tree = await render(h().renderWidget("calendar", { ctx }));
    expect(rows(tree).map((r) => r.title)).toEqual(["In the hour"]);
    expect((all(tree, "sdk-Row")[0]!.props as { swatch?: string }).swatch).toBe("#336699");
  });

  it("a tap on the card opens the agenda for the fragment's day; previous and next step it", async () => {
    const { detail } = h().pressWidget("calendar", ctx);
    expect(rows(await render(detail!.element())).map((r) => r.title)).toEqual(["Before", "In the hour"]);
    const prev = all(await render(detail!.element()), "sdk-Button").find((b) => b.props.label === "Previous day")!.props;
    expect(detail!.press(prev.onPress)).toEqual({ kind: "setParams", params: { dayOffset: -1 } });
    expect(rows(await render(detail!.element())).map((r) => r.title)).toEqual(["Yesterday"]);
    const next = all(await render(detail!.element()), "sdk-Button").find((b) => b.props.label === "Next day")!.props;
    detail!.press(next.onPress);
    expect(detail!.params).toEqual({ dayOffset: 0 });
    expect(all(await render(detail!.element()), "sdk-Button").find((b) => b.props.label === "Next day")!.props.disabled).toBe(true);
  });

  const button = async (d: { element(): ReactElement }, label: string) =>
    all(await render(d.element()), "sdk-Button").find((b) => b.props.label === label)!.props as { onPress: unknown; disabled?: boolean };

  it("pressWidget opens the agenda, from the card chrome and from the card's own press", async () => {
    const host = h();
    const chrome = host.pressWidget("calendar", ctx);
    expect(chrome.outcome).toEqual({ kind: "openDetail", params: undefined });
    expect(chrome.detail?.context).toMatchObject({ timesliceId: "t1", windowStartMs: START, windowEndMs: END });
    expect(rows(await render(chrome.detail!.element())).map((r) => r.title)).toEqual(["Before", "In the hour"]);

    const card = all(await render(host.renderWidget("calendar", { ctx })), "sdk-Card")[0]!.props as { onPress: unknown };
    const pressed = host.pressWidget("calendar", ctx, card.onPress);
    expect(pressed.outcome.kind).toBe("openDetail");
    expect(ready(pressed.detail!.state as WidgetState<AgendaData>).dayOffset).toBe(0);
    expect(host.issues).toEqual([]);
  });

  it("detail.press steps back one day at a time and stops at -6", async () => {
    const { detail } = h().pressWidget("calendar", ctx);
    const d = detail!;
    for (let i = 1; i <= 6; i++) {
      const prev = await button(d, "Previous day");
      expect(prev.disabled).toBe(false);
      expect(d.press(prev.onPress)).toEqual({ kind: "setParams", params: { dayOffset: -i } });
      expect(d.queries).toEqual([{ capability: "calendar.events", params: { dayOffset: -i } }]);
    }
    expect(d.params).toEqual({ dayOffset: MIN_DAY_OFFSET });
    expect(ready(d.state as WidgetState<AgendaData>)).toMatchObject({ dayStartMs: new Date(2026, 2, 4).getTime(), canStepBack: false });
    const prev = await button(d, "Previous day");
    expect(prev.disabled).toBe(true);
    // Even pressed while disabled, the press asks for the clamped day, not -7.
    d.press(prev.onPress);
    expect(d.params).toEqual({ dayOffset: -6 });
  });

  it("detail.press steps forward and stops at 0, the fragment's day", async () => {
    const d = h().openDetail({ context: ctx, params: { dayOffset: -2 } });
    expect(rows(await render(d.element()))).toEqual([]);
    d.press((await button(d, "Next day")).onPress);
    expect(d.params).toEqual({ dayOffset: -1 });
    expect(rows(await render(d.element())).map((r) => r.title)).toEqual(["Yesterday"]);
    d.press((await button(d, "Next day")).onPress);
    expect(d.params).toEqual({ dayOffset: 0 });
    const next = await button(d, "Next day");
    expect(next.disabled).toBe(true);
    d.press(next.onPress);
    expect(d.params).toEqual({ dayOffset: 0 });
    expect(d.history).toEqual([{ dayOffset: -2 }, { dayOffset: -1 }, { dayOffset: 0 }, { dayOffset: 0 }]);
  });
});
