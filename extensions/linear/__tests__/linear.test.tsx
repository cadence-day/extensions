/**
 * The Linear extension on the SDK's fake host and fake provider account
 * (`npm test` runs this file in UTC, America/New_York and Asia/Kolkata).
 * Every issue, identifier, workspace and token here is synthetic: no call
 * ever leaves the process.
 */
import { describe, expect, it } from "vitest";
import { act, create, type ReactTestRendererJSON } from "react-test-renderer";
import type { ReactElement } from "react";
import { checkFetchRequest, isGraphqlQueryOnly, OAUTH_PROVIDERS } from "@cadence-day/extensions-sdk";
import { createFakeHost, FAKE_ACCESS_TOKEN, type FakeHostOptions, type FakeProviderReply, type FakeProviderRequest } from "@cadence-day/extensions-testing";
import linear, { GRAPHQL_PATH, LINEAR_HOST, PAGE_SIZE, TASKS_QUERY } from "../src/index";
import { sampleFragment } from "../src/fixtures";

const MIN = 60_000;
const H = 60 * MIN;
const { startMs: START, endMs: END } = sampleFragment(); // 09:00 to 10:00 local, 15 January 2026
const NOW = END + 3 * H;
const ctx = { timesliceId: "t1", startMs: START, endMs: END, isCurrent: false, activityColor: null };

type Node = { identifier: string; title: string; url: string; startedAt: string | null; completedAt: string | null };
let nextN = 1;
/** One of Linear's `nodes`. Times in ms (null: not set); the URL is a synthetic workspace's. */
const issue = (startedMs: number | null, completedMs: number | null, o: Partial<Node> = {}): Node => {
  const identifier = o.identifier ?? `CAD-${nextN++}`;
  return {
    identifier,
    title: `Issue ${identifier}`,
    url: `https://linear.app/acme-test/issue/${identifier.toLowerCase()}/synthetic`,
    startedAt: startedMs === null ? null : new Date(startedMs).toISOString(),
    completedAt: completedMs === null ? null : new Date(completedMs).toISOString(),
    ...o,
  };
};
const answer = (nodes: unknown[]): FakeProviderReply => ({ status: 200, json: { data: { viewer: { assignedIssues: { nodes } } } } });

const body = (r: Readonly<FakeProviderRequest>) => JSON.parse(r.body!) as { query: string; operationName: string; variables: { start: string; end: string; first: number } };

/**
 * A fake Linear that applies the query's filter the way the schema says:
 * `startedAt` or `completedAt` with `gte: start, lt: end`, at most `first`.
 */
const linearServer = (all: Node[]) => (r: Readonly<FakeProviderRequest>): FakeProviderReply => {
  const { variables: v } = body(r);
  const [s, e] = [Date.parse(v.start), Date.parse(v.end)];
  const hit = (iso: string | null) => iso !== null && Date.parse(iso) >= s && Date.parse(iso) < e;
  return answer(all.filter((n) => hit(n.startedAt) || hit(n.completedAt)).slice(0, v.first));
};

const host = (respond: (r: Readonly<FakeProviderRequest>) => FakeProviderReply, o: FakeHostOptions = {}) =>
  createFakeHost(linear, { now: NOW, ...o, provider: { respond, ...o.provider } });
const serverHost = (all: Node[], o: FakeHostOptions = {}) => host(linearServer(all), o);
/** A provider that ignores the filter and returns every node: the extension's own half-open cut decides. */
const rawHost = (all: unknown[], o: FakeHostOptions = {}) => host(() => answer(all), o);

type TNode = ReactTestRendererJSON;
const render = async (el: ReactElement | null): Promise<TNode | null> => {
  if (!el) return null;
  let r!: ReturnType<typeof create>;
  await act(async () => { r = create(el); });
  return r.toJSON() as TNode | null;
};
const all = (n: TNode | null, type: string): TNode[] =>
  !n ? [] : [...(n.type === type ? [n] : []), ...(n.children ?? []).flatMap((c) => (typeof c === "string" ? [] : all(c, type)))];
const text = (n: TNode) => (n.children ?? []).filter((c): c is string => typeof c === "string").join("");
const sections = (tree: TNode | null) =>
  all(tree, "sdk-Section").map((s) => ({
    title: (s.props as { title: string }).title,
    rows: all(s, "sdk-Row").map((r) => (r.props as { detail: string }).detail),
    more: all(s, "sdk-Text").map(text),
  }));
const widget = (h: ReturnType<typeof host>) => render(h.renderWidget("tasks", { ctx }));
const reasonOf = (tree: TNode | null) => (tree?.type === "sdk-Empty" ? (tree.props as { reasonKey: string }).reasonKey : tree?.type);
/** The pressable cards inside the widget's outer card. */
const links = (tree: TNode | null) => all(tree, "sdk-Card").filter((c) => (c.props as { onPress?: unknown }).onPress !== undefined);

describe("the request", () => {
  it("is one query-only POST to api.linear.app/graphql for the fragment, made by the engine with the token", async () => {
    const h = serverHost([]);
    await widget(h);
    expect(h.provider.requests).toHaveLength(1);
    const req = h.provider.requests[0]!;
    expect(req).toMatchObject({ method: "POST", host: LINEAR_HOST, path: GRAPHQL_PATH, url: "https://api.linear.app/graphql", authorization: `Bearer ${FAKE_ACCESS_TOKEN}` });
    const b = body(req);
    expect(Object.keys(b).sort()).toEqual(["operationName", "query", "variables"]);
    expect(b.query).toBe(TASKS_QUERY);
    expect(b.operationName).toBe("FragmentTasks");
    // The fragment as UTC instants, the same in every time zone: half-open [start, end).
    expect(b.variables).toEqual({ start: new Date(START).toISOString(), end: new Date(END).toISOString(), first: PAGE_SIZE });
    expect(b.variables.start).toMatch(/Z$/);
    expect(isGraphqlQueryOnly(b.query)).toBe(true);
  });

  it("would be refused by the engine as a mutation, a GET or a body with extra keys", () => {
    const scope = { hosts: [...OAUTH_PROVIDERS.linear!.hosts], maxResponseKb: 64, perHour: 60 };
    const at = { host: LINEAR_HOST, path: GRAPHQL_PATH, method: "POST" } as const;
    expect(checkFetchRequest(scope, { ...at, body: { query: TASKS_QUERY, variables: { first: 1 } } })).not.toBeNull();
    expect(checkFetchRequest(scope, { ...at, body: { query: 'mutation { issueArchive(id: "CAD-1") { success } }' } })).toBeNull();
    expect(checkFetchRequest(scope, { ...at, body: { query: TASKS_QUERY, extensions: {} } })).toBeNull();
    expect(checkFetchRequest(scope, { ...at, method: "GET" })).toBeNull();
    expect(checkFetchRequest(scope, { ...at, path: "/oauth/token", body: { query: TASKS_QUERY } })).toBeNull();
  });
});

describe("started and completed", () => {
  it("groups by the fragment's edges: inclusive start, exclusive end", async () => {
    const tree = await widget(rawHost([
      issue(START - 1, null, { identifier: "S-1" }), // started a millisecond before
      issue(START, null, { identifier: "S-2" }), // started on the start
      issue(END - 1, null, { identifier: "S-3" }), // a millisecond before the end
      issue(END, null, { identifier: "S-4" }), // on the end: the next fragment's
      issue(START - H, START, { identifier: "C-1" }), // completed on the start
      issue(START - H, END, { identifier: "C-2" }), // completed on the end: not here
    ]));
    expect(sections(tree)).toEqual([
      { title: "Started", rows: ["S-2", "S-3"], more: [] },
      { title: "Completed", rows: ["C-1"], more: [] },
    ]);
  });

  it("lists an issue started before and completed inside the fragment under Completed", async () => {
    const tree = await widget(serverHost([issue(START - 2 * H, START + 30 * MIN, { identifier: "CAD-7" })]));
    expect(sections(tree)).toEqual([{ title: "Completed", rows: ["CAD-7"], more: [] }]);
  });

  it("lists an issue both started and completed inside the fragment once, under Completed", async () => {
    const tree = await widget(serverHost([issue(START + 5 * MIN, START + 50 * MIN, { identifier: "CAD-8" })]));
    expect(sections(tree)).toEqual([{ title: "Completed", rows: ["CAD-8"], more: [] }]);
  });

  it("lists an issue started inside and completed after the fragment under Started", async () => {
    const tree = await widget(serverHost([issue(START + 5 * MIN, END + H, { identifier: "CAD-9" })]));
    expect(sections(tree)).toEqual([{ title: "Started", rows: ["CAD-9"], more: [] }]);
  });

  it("follows Linear's current state for a reopened issue: completedAt is cleared, so it is never Completed", async () => {
    // Completed in the fragment, then reopened: Linear clears completedAt, the start stays before the fragment.
    const reopened = issue(START - H, null, { identifier: "CAD-10" });
    // Reopened into a started status inside the fragment: it shows under Started.
    const restarted = issue(START + 20 * MIN, null, { identifier: "CAD-11" });
    expect(reasonOf(await widget(rawHost([reopened])))).toBe("ext.linear.empty.none");
    expect(sections(await widget(rawHost([reopened, restarted])))).toEqual([{ title: "Started", rows: ["CAD-11"], more: [] }]);
  });

  it("orders each group by time, then identifier, and drops a repeated identifier", async () => {
    const tree = await widget(rawHost([
      issue(START + 30 * MIN, null, { identifier: "CAD-3" }),
      issue(START + 10 * MIN, null, { identifier: "CAD-2" }),
      issue(START + 10 * MIN, null, { identifier: "CAD-1" }),
      issue(START + 10 * MIN, null, { identifier: "CAD-1" }),
    ]));
    expect(sections(tree)[0]!.rows).toEqual(["CAD-1", "CAD-2", "CAD-3"]);
  });

  it("shows five per group and says how many more", async () => {
    const nodes = [
      ...Array.from({ length: 7 }, (_, i) => issue(START + i * MIN, null, { identifier: `ST-${i + 1}` })),
      ...Array.from({ length: 5 }, (_, i) => issue(START - H, START + i * MIN, { identifier: `DN-${i + 1}` })),
    ];
    expect(sections(await widget(serverHost(nodes)))).toEqual([
      { title: "Started", rows: ["ST-1", "ST-2", "ST-3", "ST-4", "ST-5"], more: ["+2 more"] },
      { title: "Completed", rows: ["DN-1", "DN-2", "DN-3", "DN-4", "DN-5"], more: [] },
    ]);
  });

  it("shows only the title and the identifier", async () => {
    const tree = await widget(serverHost([issue(START, null, { identifier: "CAD-42", title: "  Fix the sync  " })]));
    const row = all(tree, "sdk-Row")[0]!;
    expect(row.props).toEqual({ title: "Fix the sync", detail: "CAD-42" });
    const blank = await widget(serverHost([issue(START, null, { identifier: "CAD-43", title: " " })]));
    expect(all(blank, "sdk-Row")[0]!.props).toEqual({ title: "Untitled issue", detail: "CAD-43" });
  });

  it("skips a node without a usable identifier, and is quiet when nothing is left", async () => {
    const odd = [{ ...issue(START, null), identifier: "" }, { ...issue(START, null), identifier: 7 }, null, "x", { title: "no id" }];
    expect(reasonOf(await widget(rawHost(odd)))).toBe("ext.linear.empty.none");
    expect(reasonOf(await widget(serverHost([])))).toBe("ext.linear.empty.none");
    expect(reasonOf(await widget(rawHost([issue(START - H, START - 1)])))).toBe("ext.linear.empty.none");
  });
});

describe("links", () => {
  it("opens the issue on linear.app when a row is pressed (openLink)", async () => {
    const h = serverHost([issue(START, null, { identifier: "CAD-5" })]);
    const tree = await widget(h);
    const [card] = links(tree);
    expect(card!.props).toMatchObject({
      accessibilityLabel: "CAD-5, Issue CAD-5. Opens in Linear",
      onPress: { action: "openLink", params: { url: "https://linear.app/acme-test/issue/cad-5/synthetic" } },
    });
    // The outer card is not a button: only the rows are.
    expect(all(tree, "sdk-Card")[0]!.props).not.toHaveProperty("onPress");
    const { outcome } = h.pressWidget("tasks", ctx, (card!.props as { onPress: unknown }).onPress);
    expect(outcome).toEqual({ kind: "openLink", url: "https://linear.app/acme-test/issue/cad-5/synthetic" });
    expect(h.linkOpens).toEqual([{ surface: "widget", url: "https://linear.app/acme-test/issue/cad-5/synthetic" }]);
  });

  it("draws a row without a link when Linear's url is outside the grant, and the engine ignores such a press", async () => {
    const bad = [
      "https://evil.example/issue/x", "http://linear.app/acme/issue/cad-1", "https://linear.app/acme/issue/cad-1?ref=x",
      "https://linear.app/acme/issue/cad-1#c", "https://user@linear.app/acme", "https://api.linear.app/graphql", 42, null,
    ];
    const h = rawHost(bad.map((url, i) => ({ ...issue(START + i, null, { identifier: `BAD-${i + 1}` }), url })));
    const tree = await widget(h);
    expect(sections(tree)).toEqual([{ title: "Started", rows: ["BAD-1", "BAD-2", "BAD-3", "BAD-4", "BAD-5"], more: ["+3 more"] }]);
    expect(links(tree)).toEqual([]);
    for (const url of bad.filter((u): u is string => typeof u === "string")) {
      expect(h.pressWidget("tasks", ctx, { action: "openLink", params: { url } }).outcome).toEqual({ kind: "ignored" });
    }
    expect(h.linkOpens).toEqual([]);
  });

  it("does nothing in sample mode, and needs the links.open grant", async () => {
    const h = serverHost([]);
    const sample = await render(h.renderWidget("tasks", { ctx, mode: "sample", seed: 1 }));
    const press = (links(sample)[0]!.props as { onPress: unknown }).onPress;
    expect(h.pressWidget("tasks", ctx, press, "sample").outcome).toEqual({ kind: "ignored" });
    const noLinks = serverHost([], { granted: ["auth.oauth", "network.fetch"] });
    expect(noLinks.pressWidget("tasks", ctx, press).outcome).toEqual({ kind: "ignored" });
    expect([...h.linkOpens, ...noLinks.linkOpens]).toEqual([]);
  });
});

describe("states", () => {
  it("reads a GraphQL errors array as nothing to show, even beside partial data", async () => {
    const errors = [{ message: "Entity not found", path: ["viewer", "assignedIssues"], extensions: { code: "INVALID_INPUT" } }];
    expect(reasonOf(await widget(host(() => ({ status: 200, json: { data: null, errors } }))))).toBe("no-data");
    const partial = { data: { viewer: { assignedIssues: { nodes: [issue(START, null)] } } }, errors };
    expect(reasonOf(await widget(host(() => ({ status: 200, json: partial }))))).toBe("no-data");
    expect(reasonOf(await widget(host(() => ({ status: 400, json: { errors } }))))).toBe("no-data");
  });

  it("says Linear is busy on a 429 or a RATELIMITED error, without a refresh", async () => {
    const limited = { errors: [{ message: "Rate limit exceeded", extensions: { code: "RATELIMITED" } }] };
    for (const status of [429, 400, 200]) {
      const h = host(() => ({ status, json: limited }));
      expect(reasonOf(await widget(h))).toBe("ext.linear.empty.rateLimited");
      expect(h.provider.refreshes).toBe(0);
    }
    expect(reasonOf(await widget(host(() => ({ status: 429, json: {} }))))).toBe("ext.linear.empty.rateLimited");
  });

  it("treats any other answer as nothing to show", async () => {
    for (const reply of [{ status: 500, text: "oops" }, { status: 404, json: {} }, { status: 200, json: { data: { viewer: null } } }, { status: 200, json: [] }, { status: 200, text: "<html>" }]) {
      expect(reasonOf(await widget(host(() => reply)))).toBe("no-data");
    }
  });

  it("handles a 401 with one refresh and one retry, with the new token", async () => {
    let calls = 0;
    const h = host(() => (++calls === 1 ? { status: 401, json: { errors: [{ message: "Authentication required" }] } } : answer([issue(START, null, { identifier: "CAD-1" })])));
    expect(sections(await widget(h))[0]!.rows).toEqual(["CAD-1"]);
    expect(h.provider.requests.map((r) => r.authorization)).toEqual([`Bearer ${FAKE_ACCESS_TOKEN}`, `Bearer ${FAKE_ACCESS_TOKEN}.r1`]);
  });

  it("asks to reconnect after a refused refresh; a 401 after one that worked is no data, still connected", async () => {
    const twice = host(() => ({ status: 401, json: {} }));
    expect(reasonOf(await widget(twice))).toBe("no-data");
    expect(twice.provider.connection).toBe("connected");
    const refused = host(() => ({ status: 401, json: {} }), { provider: { refresh: "invalid_grant" } });
    expect(reasonOf(await widget(refused))).toBe("unavailable.reconnect");
  });

  it("points to Settings when Linear is not connected, never a sign-in prompt, and sends nothing", async () => {
    const h = serverHost([issue(START, null)], { provider: { connection: "disconnected" } });
    const tree = await widget(h);
    expect(reasonOf(tree)).toBe("ext.linear.empty.notConnected");
    expect(h.t("empty.notConnected")).toMatch(/Settings/);
    expect(all(tree, "sdk-Button")).toEqual([]);
    expect(h.provider.requests).toEqual([]);
    // Without the grants the engine does not mount the widget at all.
    expect(serverHost([], { granted: ["network.fetch"] }).renderWidget("tasks", { ctx })).toBeNull();
  });

  it("answers the kill switch before any request", async () => {
    const h = serverHost([issue(START, null)], { disabled: true });
    expect(reasonOf(await widget(h))).toBe("unavailable.disabled");
    expect(h.provider.requests).toEqual([]);
  });

  it("shows the engine's offline state on a timeout or a network error, keeps the token, and stores nothing", async () => {
    for (const reply of ["timeout", "network-error"] as const) {
      const h = host(() => reply);
      expect(reasonOf(await widget(h))).toBe("no-data");
      expect(h.provider.connection).toBe("connected");
    }
    // Nothing is cached: an earlier answer does not survive going offline.
    let online = true;
    const h = host(() => (online ? answer([issue(START, null)]) : "network-error"));
    expect(sections(await widget(h))).toHaveLength(1);
    online = false;
    expect(reasonOf(await widget(h))).toBe("no-data");
  });

  it("draws samples without a request", async () => {
    const h = serverHost([]);
    for (const seed of [0, 1, 2, 3, 4, 5, 6]) {
      const tree = await render(h.renderWidget("tasks", { ctx, mode: "sample", seed }));
      expect(all(tree, "sdk-Row").length).toBeGreaterThan(0);
    }
    const busy = await render(h.renderWidget("tasks", { ctx, mode: "sample", seed: 6 }));
    expect(sections(busy).find((s) => s.title === "Completed")?.more).toEqual(["+1 more"]);
    expect(h.provider.requests).toEqual([]);
  });
});

describe("the token", () => {
  it("never reaches results, state or the rendered tree, through a refresh too", async () => {
    let calls = 0;
    const h = host((r) => (++calls === 1 ? { status: 401, json: {} } : answer([issue(START, null, { title: r.path })])));
    const results = h.resolve([{ capability: "network.fetch", key: "k", params: { host: LINEAR_HOST, path: GRAPHQL_PATH, method: "POST", body: { query: TASKS_QUERY } } }]);
    const tree = await widget(h);
    const seen = JSON.stringify([results, tree, h.issues]);
    expect(h.provider.refreshes).toBe(1);
    expect(seen).not.toContain(FAKE_ACCESS_TOKEN);
    expect(seen).not.toMatch(/authorization|bearer|access_token|refresh_token/i);
    expect(Object.keys(results["network.fetch"]!.k!)).toEqual(["status", "json"]);
    expect(h.resolve([{ capability: "auth.oauth" }])).toEqual({});
  });
});
