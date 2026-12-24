/** `followUp` (SDK 1.6.0): a second round of `network.fetch` queries, as the engine runs it. */
import { describe, expect, it, vi } from "vitest";
import { defineExtension, type CapabilityQuery, type CapabilityResults, type ExtensionDefinition, type WidgetState } from "@cadence-day/extensions-sdk";
import base from "../fixtures/github-peek/src/index";
import { createFakeHost, type FakeHostOptions, type FakeProviderReply } from "../src/index";

const H = 3_600_000;
const START = Date.UTC(2026, 2, 10, 9);
const ctx = { timesliceId: "t1", startMs: START, endMs: START + H, isCurrent: false, activityColor: null };
const q = (key: unknown, query = "{ viewer { id } }", extra: object = {}) =>
  ({ capability: "network.fetch", key, params: { host: "api.github.com", path: "/graphql", method: "POST", body: { query }, ...extra } }) as CapabilityQuery;
const ok = (json: unknown = { n: 1 }): FakeProviderReply => ({ status: 200, json });

/** github-peek's manifest with these functions; `ready` data is what `select` got from `network.fetch`. */
function setup(followUp: ((r: CapabilityResults, c: unknown, p?: unknown) => unknown) | undefined, o: FakeHostOptions = {}, first: CapabilityQuery[] = [q("one")], perHour = 120) {
  const select = vi.fn((r: CapabilityResults): WidgetState<unknown> => ({ status: "ready", data: r["network.fetch"] }));
  const spy = followUp && vi.fn(followUp as (r: CapabilityResults) => CapabilityQuery[]);
  const surface = { request: () => first, ...(spy ? { followUp: spy } : {}), select };
  const def = defineExtension({
    manifest: { ...base.manifest, capabilities: base.manifest.capabilities.map((c) => (c.id === "network.fetch" ? { ...c, scope: { ...(c.scope as object), perHour } } : c)) },
    widgets: [{ ...base.widgets[0]!, ...surface }],
    detailSheet: { ...base.detailSheet!, ...surface },
  } as ExtensionDefinition);
  const h = createFakeHost(def, { now: START + 5 * H, ...o, provider: { respond: () => ok(), ...o.provider } });
  const widget = () => (h.renderWidget("work", { ctx })!.props as { state: WidgetState<unknown> }).state;
  return { h, widget, select, spy };
}
const keys = (s: WidgetState<unknown>) => (s.status === "ready" ? Object.keys(s.data as object) : s);

describe("followUp", () => {
  it("gets the first round's answers, and select runs once with both, on the widget and on the sheet", () => {
    const next = (r: CapabilityResults) => [q("two", `{ node(id: "${(r["network.fetch"]!.one!.json as { id: string }).id}") { id } }`)];
    const { h, widget, select, spy } = setup(next, { provider: { respond: (r) => ok(r.body!.includes("node(") ? { from: 2 } : { id: "U_1" }) } });
    expect(widget()).toEqual({ status: "ready", data: { one: { status: 200, json: { id: "U_1" } }, two: { status: 200, json: { from: 2 } } } });
    expect(h.provider.requests[1]!.body).toContain("U_1");
    expect([spy!.mock.calls.length, select.mock.calls.length]).toEqual([1, 1]);
    const d = h.openDetail({ context: ctx, params: { p: 1 } });
    expect(keys(d.state)).toEqual(["one", "two"]);
    expect(d.queries.map((x) => x.key)).toEqual(["one", "two"]);
    expect(spy!.mock.calls[1]!.slice(1)).toEqual([d.context, { p: 1 }]);
    d.setParams({ p: 2 });
    expect([spy!.mock.calls.length, h.provider.requests.length]).toEqual([3, 6]);
    expect(h.issues).toEqual([]);
  });

  it("can't change what select gets, and an empty list asks nothing more", () => {
    const { h, widget } = setup((r) => { (r as Record<string, unknown>)["network.fetch"] = {}; return []; });
    expect(keys(widget())).toEqual(["one"]);
    expect(h.issues).toEqual(["data-unexpected"]); // the results are frozen: the assignment throws
    const none = setup(() => []);
    expect(keys(none.widget())).toEqual(["one"]);
    expect([none.h.provider.requests.length, none.h.issues]).toEqual([1, []]);
  });

  it.each([
    ["a throw", () => { throw new Error("x"); }],
    ["a promise", () => Promise.resolve([q("two")])],
    ["not a list", () => q("two")],
    ["an entry that is not a query", () => [null]],
    ["a key of the first round", () => [q("two"), q("one")]],
    ["the same key twice", () => [q("two"), q("two")]],
    ["no key", () => [q(undefined)]],
    ["a malformed key", () => [q("bad key")]],
    ["another capability", () => [q("two"), { capability: "timeslice.context" }]],
    ["a host outside the grant", () => [q("two"), q("three", undefined, { host: "example.com" })]],
    ["a mutation", () => [q("two", "mutation { x }")]],
  ] as [string, () => unknown][])("%s: the whole follow-up is skipped, and select still runs with the first round", (_name, next) => {
    const { h, widget, select } = setup(next);
    expect(keys(widget())).toEqual(["one"]);
    expect([h.provider.requests.length, select.mock.calls.length, h.issues]).toEqual([1, 1, ["data-unexpected"]]);
  });

  it("is not called when the first round answered nothing, when disabled or in sample mode", () => {
    for (const o of [{ provider: { connection: "disconnected" } }, { provider: { respond: () => "timeout" } }, { disabled: true }] as FakeHostOptions[]) {
      const { widget, spy, select } = setup(() => [q("two")], o);
      expect(widget().status).toBe("empty");
      expect([spy!.mock.calls.length, select.mock.calls.length]).toEqual([0, 0]);
    }
    const { h, spy } = setup(() => [q("two")]);
    h.renderWidget("work", { ctx, mode: "sample" });
    h.openDetail({ context: ctx, mode: "sample" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("spends the same hourly budget and keeps the size cap: what fails is a missing key", () => {
    const { h, widget } = setup(() => [q("two"), q("three")], {}, [q("one")], 2);
    expect(keys(widget())).toEqual(["one", "two"]);
    expect(h.provider.requests).toHaveLength(2);
    let calls = 0;
    const big = setup(() => [q("two")], { provider: { respond: () => ok(++calls === 1 ? {} : "x".repeat(512 * 1024)) } });
    expect(keys(big.widget())).toEqual(["one"]);
  });

  it("a sign-in lost in the second round: select still runs, and the next resolve asks to reconnect", () => {
    let calls = 0;
    const { h, widget } = setup(() => [q("two")], { provider: { refresh: "invalid_grant", respond: () => (++calls === 1 ? ok() : { status: 401, json: {} }) } });
    expect(keys(widget())).toEqual(["one"]);
    expect(h.provider.connection).toBe("reconnect");
    expect(widget()).toEqual({ status: "empty", reason: "unavailable.reconnect" });
  });
});
