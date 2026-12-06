import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ReactElement } from "react";
import dayPeek from "../fixtures/day-peek/src/index";
import { defineExtension, type ExtensionDefinition } from "@cadence-day/extensions-sdk";
import { createFakeHost } from "../src/fakeHost";

const ctx = { timesliceId: "t1", startMs: 3_600_000, endMs: 7_200_000, isCurrent: false, activityColor: null };
const EVENTS = { "calendar.events": [{ startMs: 5_400_000, color: "accent" }, { startMs: 1, color: "accent" }] };
const render = async (el: ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => { r = create(el); });
  return r.toJSON();
};

describe("defineExtension", () => {
  it("refuses code and manifest that disagree on widgets", () => {
    const widgets: ExtensionDefinition["widgets"] = [];
    expect(() => defineExtension({ manifest: dayPeek.manifest, widgets })).toThrow(/manifest widgets/);
  });
});

describe("fake host", () => {
  it("renders the fixture widget from declared, granted capabilities only", async () => {
    const host = createFakeHost(dayPeek, { data: EVENTS });
    expect(await render(host.renderWidget("next-event", { ctx })!)).toMatchObject({
      type: "sdk-Card",
      children: [{ type: "sdk-Stat", props: { label: "Starts at", value: "01:30" } }],
    });
  });

  it("answers an undeclared capability like no data, so a probe learns nothing", () => {
    const host = createFakeHost(dayPeek, { granted: ["calendar.events", "health.hourly"], data: { ...EVENTS, "health.hourly": [1] } });
    expect(host.resolve([{ capability: "health.hourly" }])).toEqual({});
    expect(host.resolve([{ capability: "calendar.events" }])).toEqual({ "calendar.events": EVENTS["calendar.events"] });
  });

  it("shows an empty state, not an error, when there is no data", async () => {
    const host = createFakeHost(dayPeek, { data: { "calendar.events": [] } });
    expect(await render(host.renderWidget("next-event", { ctx })!)).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "ext.day-peek.none" } });
  });

  it("like the engine, never calls select when nothing it asked for came back", async () => {
    const host = createFakeHost(dayPeek, { data: {} });
    expect(await render(host.renderWidget("next-event", { ctx })!)).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
  });

  it("leaves the widget absent when its capability is not granted", () => {
    const host = createFakeHost(dayPeek, { granted: [], data: EVENTS });
    expect(host.renderWidget("next-event", { ctx })).toBeNull();
  });

  it("renders sample mode from fixtures without touching capabilities", async () => {
    const host = createFakeHost(dayPeek, { data: {} });
    expect(await render(host.renderWidget("next-event", { ctx, mode: "sample", seed: 2 })!)).toMatchObject({ type: "sdk-Card" });
  });
});
