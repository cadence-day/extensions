import { describe, expect, it } from "vitest";
import { act, create/*TS*/, type ReactTestRendererJSON/*/TS*/ } from "react-test-renderer";
/*TS*/import type { ReactElement } from "react";
/*/TS*/import { createFakeHost, fakeFormat } from "@cadence-day/extensions-testing";
import extension from "../src/index";
import { READS, rowCount, summarize } from "../src/summary";

/** 09:00 to 10:00 local, an hour in the past. */
const START = new Date(2026, 2, 10, 9, 0).getTime();
const END = START + 60 * 60_000;
const NOW = END + 60 * 60_000;
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };
const hour = `${fakeFormat.time(START)} – ${fakeFormat.time(END)}`;

/*TS*/type Node = ReactTestRendererJSON;
/*/TS*/async function render(el/*TS*/: ReactElement | null/*/TS*/) {
  if (!el) return null;
  let r/*TS*/!: ReturnType<typeof create>/*/TS*/;
  await act(async () => {
    r = create(el);
  });
  return r.toJSON()/*TS*/ as Node | null/*/TS*/;
}
const all = (n/*TS*/: Node | null/*/TS*/, type/*TS*/: string/*/TS*/)/*TS*/: Node[]/*/TS*/ =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const text = (n/*TS*/: Node/*/TS*/) => (n.children ?? []).filter((c) => typeof c === "string").join("");

describe("main widget", () => {
  it("draws the hour it is shown for, and one row per declared read", async () => {
    const host = createFakeHost(extension, { now: NOW, sources: {} });
    const tree = await render(host.renderWidget("main", { ctx }));
    expect(all(tree, "sdk-Text").map(text)).toEqual([hour]);
    expect(all(tree, "sdk-Row").map((r) => r.props.title)).toEqual([...READS]);
    expect(host.issues).toEqual([]);
  });

  it("renders sample mode from synthetic fixtures", async () => {
    const host = createFakeHost(extension, { now: NOW, sources: {} });
    const tree = await render(host.renderWidget("main", { ctx, mode: "sample", seed: 3 }));
    expect(all(tree, "sdk-Card")).toHaveLength(1);
  });

  it("is quiet when the engine has nothing for the hour", async () => {
    const tree = await render(createFakeHost(extension, { now: NOW }).renderWidget("main", { ctx }));
    expect(tree).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "no-data" } });
  });
});

describe("showReads preference", () => {
  it("is on by default, and hides the rows while it is off", async () => {
    const host = createFakeHost(extension, { now: NOW, sources: {} });
    expect(host.preferences).toEqual({ showReads: true });
    host.setPreference("showReads", false);
    const tree = await render(host.renderWidget("main", { ctx }));
    expect(all(tree, "sdk-Row")).toEqual([]);
    expect(all(tree, "sdk-Text").map(text)).toEqual([hour]);
  });
});

describe("summary (pure)", () => {
  it("counts rows, and treats an absent answer as none", () => {
    expect(rowCount([1, 2, 3])).toBe(3);
    expect(rowCount(undefined)).toBe(0);
    expect(summarize({}, { startMs: START, endMs: END }).reads.every((r) => r.rows === 0)).toBe(true);
  });
});
