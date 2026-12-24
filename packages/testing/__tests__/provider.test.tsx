import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { defineExtension, type CapabilityQuery, type ExtensionDefinition } from "@cadence-day/extensions-sdk";
import strava from "../fixtures/strava-peek/src/index";
import dayPeek from "../fixtures/day-peek/src/index";
import { DISABLED, FAKE_ACCESS_TOKEN, NO_DATA, createFakeHost, type FakeHostOptions, type FakeProviderReply } from "../src/index";

const H = 3_600_000;
const START = Date.UTC(2026, 2, 10, 9);
const NOW = START + 5 * H;
const ctx = { timesliceId: "t1", startMs: START, endMs: START + H, isCurrent: false, activityColor: null };
const RIDES = [
  { name: "Morning ride", sport_type: "Ride", moving_time: 1800, athlete: { id: 1 } },
  { name: "Run", sport_type: "Run", moving_time: 600 },
];
const ok = (json: unknown = RIDES): FakeProviderReply => ({ status: 200, json });
const host = (o: FakeHostOptions = {}) => createFakeHost(strava, { now: NOW, ...o });

type Node = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<Node | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as Node | null;
};
const all = (n: Node | null, type: string): Node[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const emptyReason = async (h: ReturnType<typeof host>) => {
  const tree = await render(h.renderWidget("activities", { ctx }));
  return tree?.type === "sdk-Empty" ? (tree.props as { reasonKey: string }).reasonKey : tree?.type;
};
const q = (key: string | undefined, path = "/api/v3/athlete/activities", extra: object = {}): CapabilityQuery => ({
  capability: "network.fetch", ...(key === undefined ? {} : { key }), params: { host: "www.strava.com", path, method: "GET", ...extra },
});

describe("connected: the engine makes the request, the extension gets status and JSON", () => {
  it("renders the fragment's activities from the declared request", async () => {
    const h = host({ provider: { respond: () => ok() } });
    const tree = await render(h.renderWidget("activities", { ctx }));
    expect(all(tree, "sdk-Row").map((r) => (r.props as { title: string }).title)).toEqual(["Morning ride", "Run"]);
    expect(h.provider.requests).toHaveLength(1);
    expect(h.provider.requests[0]).toMatchObject({
      method: "GET",
      url: `https://www.strava.com/api/v3/athlete/activities?after=${START / 1000}&before=${(START + H) / 1000}&per_page=30`,
      authorization: `Bearer ${FAKE_ACCESS_TOKEN}`,
      body: null,
    });
  });

  it("never lets the token reach results, state or the rendered tree", async () => {
    const h = host({ provider: { respond: (r) => ok({ echo: r.url }), refresh: "ok" } });
    const results = h.resolve([q("a")]);
    const tree = await render(h.renderWidget("activities", { ctx }));
    const seen = JSON.stringify([results, tree, h.issues]);
    expect(seen).not.toContain(FAKE_ACCESS_TOKEN);
    expect(seen).not.toMatch(/authorization|Bearer/i);
    expect(Object.keys(results["network.fetch"]!.a!)).toEqual(["status", "json"]);
  });

  it("keys results by query key, runs the first of a repeated key, and skips a query without a valid key", () => {
    const h = host({ provider: { respond: (r) => ok({ path: r.path }) } });
    const res = h.resolve([q("one", "/api/v3/athlete"), q("two", "/api/v3/athlete/activities"), q("one", "/api/v3/x"), q(undefined), q("bad key")]);
    expect(res).toEqual({
      "network.fetch": {
        one: { status: 200, json: { path: "/api/v3/athlete" } },
        two: { status: 200, json: { path: "/api/v3/athlete/activities" } },
      },
    });
    expect(Object.isFrozen(res["network.fetch"])).toBe(true);
    expect(h.provider.requests).toHaveLength(2);
  });

  it("passes a 4xx with a JSON body through, so the extension can tell 404 from no data", () => {
    const h = host({ provider: { respond: () => ({ status: 404, json: { message: "Record Not Found" } }) } });
    expect(h.resolve([q("a")])["network.fetch"]?.a).toEqual({ status: 404, json: { message: "Record Not Found" } });
  });

  it("answers an auth.oauth query with nothing: the account is never data", () => {
    const h = host({ provider: { respond: () => ok() } });
    expect(h.resolve([{ capability: "auth.oauth" }])).toEqual({});
  });
});

describe("requests outside the grant are never sent", () => {
  it.each([
    ["another host", { capability: "network.fetch", key: "a", params: { host: "evil.example.com", path: "/api/v3/x", method: "GET" } }],
    ["a path outside the prefix", q("a", "/oauth/token")],
    ["an encoded traversal", q("a", "/api/v3/%2e%2e/oauth")],
    ["a method not granted", q("a", "/api/v3/x", { method: "POST", body: {} })],
    ["a header", q("a", "/api/v3/x", { headers: { Authorization: "Bearer stolen" } })],
  ] as [string, CapabilityQuery][])("%s: no-data and no request", (_name, query) => {
    const h = host({ provider: { respond: () => ok() } });
    expect(h.resolve([query])).toEqual({});
    expect(h.provider.requests).toHaveLength(0);
  });

  it("stops at perHour: past the budget, no-data and no request", () => {
    const two = defineExtension({
      ...strava,
      manifest: {
        ...strava.manifest,
        capabilities: strava.manifest.capabilities.map((c) => (c.id === "network.fetch" ? { ...c, scope: { ...(c.scope as object), perHour: 2 } } : c)),
      },
    } as ExtensionDefinition);
    const h = createFakeHost(two, { now: NOW, provider: { respond: () => ok() } });
    expect(Object.keys(h.resolve([q("a"), q("b"), q("c")])["network.fetch"]!)).toEqual(["a", "b"]);
    expect(h.provider.requests).toHaveLength(2);
  });
});

describe("what the provider answers", () => {
  it.each([
    ["a network error (the token is kept)", "network-error"],
    ["a timeout (the token is kept)", "timeout"],
    ["a redirect (refused)", { status: 302, json: {} }],
    ["a 5xx", { status: 503, json: {} }],
    ["a non-JSON body", { status: 200, text: "<html></html>" }],
    ["a body over maxResponseKb", { status: 200, json: ["x".repeat(256 * 1024)] }],
  ] as [string, FakeProviderReply][])("%s: no-data", async (_name, reply) => {
    const h = host({ provider: { respond: () => reply } });
    expect(await emptyReason(h)).toBe("no-data");
    expect(h.provider.connection).toBe("connected");
  });
});

describe("connection states (PRD §11.2 steps 8 to 10)", () => {
  it("not connected: unavailable.permission, no request", async () => {
    const h = host({ provider: { connection: "disconnected", respond: () => ok() } });
    expect(await emptyReason(h)).toBe("unavailable.permission");
    expect(h.provider.requests).toHaveLength(0);
  });

  it("auth.oauth not granted: unavailable.permission, no request", () => {
    const h = host({ granted: ["network.fetch"], provider: { respond: () => ok() } });
    expect(h.resolve([q("a")])).toEqual({});
    expect(h.provider.requests).toHaveLength(0);
  });

  it("needs a reconnect: unavailable.reconnect, no request", async () => {
    const h = host({ provider: { connection: "reconnect", respond: () => ok() } });
    expect(await emptyReason(h)).toBe("unavailable.reconnect");
    expect(h.provider.requests).toHaveLength(0);
  });

  it("a 401: one refresh, one retry with the rotated token, then data", async () => {
    let calls = 0;
    const h = host({ provider: { respond: () => (++calls === 1 ? { status: 401, json: {} } : ok()) } });
    expect(all(await render(h.renderWidget("activities", { ctx })), "sdk-Row")).toHaveLength(2);
    expect(h.provider.refreshes).toBe(1);
    expect(h.provider.requests.map((r) => r.authorization)).toEqual([`Bearer ${FAKE_ACCESS_TOKEN}`, `Bearer ${FAKE_ACCESS_TOKEN}.r1`]);
  });

  it("a refused refresh (invalid_grant): unavailable.reconnect, and every later query too, with no request", async () => {
    const h = host({ provider: { respond: () => ({ status: 401, json: {} }), refresh: "invalid_grant" } });
    expect(await emptyReason(h)).toBe("unavailable.reconnect");
    expect(h.provider.connection).toBe("reconnect");
    expect(h.provider.requests).toHaveLength(1);
    expect(await emptyReason(h)).toBe("unavailable.reconnect");
    expect(h.provider.requests).toHaveLength(1);
  });

  it("a 401 after a refresh that worked is a refused permission: no-data, the token is kept and not refreshed again", async () => {
    let refuse = true;
    const h = host({ provider: { respond: () => (refuse ? { status: 401, json: {} } : ok()) } });
    expect(await emptyReason(h)).toBe("no-data");
    expect([h.provider.refreshes, h.provider.requests.length, h.provider.connection]).toEqual([1, 2, "connected"]);
    expect(await emptyReason(h)).toBe("no-data");
    expect([h.provider.refreshes, h.provider.requests.length]).toEqual([1, 3]);
    refuse = false; // the permission was given: the same sign-in works
    expect(await emptyReason(h)).toBe("sdk-Card");
    h.provider.connect();
    refuse = true;
    await emptyReason(h);
    expect(h.provider.refreshes).toBe(2);
  });

  it("reconnecting and disconnecting change what the next query answers", async () => {
    const h = host({ provider: { connection: "reconnect", respond: () => ok() } });
    h.provider.connect();
    expect(all(await render(h.renderWidget("activities", { ctx })), "sdk-Row")).toHaveLength(2);
    h.provider.disconnect();
    expect(await emptyReason(h)).toBe("unavailable.permission");
  });
});

describe("the kill switch (unavailable.disabled)", () => {
  it("answers before any request, for a provider extension and a plain one", async () => {
    const h = host({ disabled: true, provider: { respond: () => ok() } });
    expect(await emptyReason(h)).toBe("unavailable.disabled");
    expect(h.resolve([q("a")])).toEqual({});
    expect(h.provider.requests).toHaveLength(0);
    const cal = createFakeHost(dayPeek, { disabled: true, data: { "calendar.events": [{ startMs: ctx.startMs, color: "accent" }] } });
    expect(await render(cal.renderWidget("next-event", { ctx }))).toMatchObject({ type: "sdk-Empty", props: { reasonKey: "unavailable.disabled" } });
    expect(DISABLED).toEqual({ status: "empty", reason: "unavailable.disabled" });
  });

  it("is not the reason when the extension is on: a failed request stays no-data", async () => {
    expect(await emptyReason(host({ provider: { respond: () => "timeout" } }))).toBe("no-data");
    expect(NO_DATA).toEqual({ status: "empty", reason: "no-data" });
  });
});
