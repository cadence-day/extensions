import { describe, expect, it } from "vitest";
import {
  FETCH_LIMITS, OAUTH_PROVIDERS, acceptFetchResponse, checkFetchRequest, checkFollowUp, hostProblem, isCleanPath, isFetchKey,
  isGraphqlQueryOnly, pathWithin, type FetchHostGrant, type FetchScope,
} from "../src/index";

const STRAVA: FetchHostGrant = { host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["GET"] };
const LINEAR: FetchHostGrant = { host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" };
const scope = (...hosts: FetchHostGrant[]): Pick<FetchScope, "hosts"> => ({ hosts });
const get = (path: string, extra: object = {}) => ({ host: "www.strava.com", path, method: "GET", ...extra });
const gql = (body: unknown) => ({ host: "api.linear.app", path: "/graphql", method: "POST", body });

describe("hostProblem: exact HTTPS hosts only", () => {
  it.each(["www.strava.com", "api.linear.app", "a-b.example.co.uk", "x1.io"])("accepts %s", (h) => {
    expect(hostProblem(h)).toBeNull();
  });
  it.each([
    ["a wildcard", "*.strava.com"],
    ["a scheme", "https://www.strava.com"],
    ["a plain-http scheme", "http://www.strava.com"],
    ["a port", "www.strava.com:443"],
    ["an IPv4 address", "10.0.0.1"],
    ["an IPv6 address", "[::1]"],
    ["a bare IPv6 address", "::1"],
    ["localhost", "localhost"],
    ["upper case", "WWW.strava.com"],
    ["a path", "www.strava.com/api"],
    ["user info", "me@www.strava.com"],
    ["an empty label", "www..strava.com"],
    ["a trailing dot", "www.strava.com."],
    ["a leading hyphen", "-x.strava.com"],
    ["an empty string", ""],
    ["a non-string", 42],
  ])("refuses %s", (_name, h) => {
    expect(hostProblem(h)).toEqual(expect.any(String));
  });
});

describe("paths", () => {
  it("accepts clean absolute paths and refuses traversal, query, fragment and odd characters", () => {
    expect(["/", "/api/v3/", "/api/v3/athlete/activities", "/graphql", "/a/%20b", "/a:b@c"].map(isCleanPath)).toEqual([true, true, true, true, true, true]);
    expect(["api", "/a/../b", "/a/./b", "/..", "/a//b", "/a/%2e%2e/b", "/a%2Fb", "/a%5cb", "/a?x=1", "/a#x", "/a b", "/a\\b", "/a%zz", 7].map(isCleanPath))
      .toEqual(new Array(14).fill(false));
  });
  it("matches a prefix at a segment boundary only", () => {
    expect([
      pathWithin("/api/v3/athlete", "/api/v3/"),
      pathWithin("/api/v3/", "/api/v3/"),
      pathWithin("/graphql", "/graphql"),
      pathWithin("/graphql/x", "/graphql"),
      pathWithin("/graphqlx", "/graphql"),
      pathWithin("/api/v3", "/api/v3/"),
      pathWithin("/api/v2/x", "/api/v3/"),
    ]).toEqual([true, true, true, true, false, false, false]);
  });
});

describe("isGraphqlQueryOnly", () => {
  it.each([
    ["the shorthand", "{ viewer { id } }"],
    ["a named query with variables and a default object", 'query Issue($id: String!, $f: F = { a: [1, 2] }) { issue(id: $id) { title } }'],
    ["queries and fragments", "query A { ...F } fragment F on Issue { id } query B { viewer { id } }"],
    ["the word mutation in a comment or a string", '# mutation { x }\nquery { search(q: "mutation { x }") { id } }'],
    ["a block string", 'query { a(d: """mutation\n{ "x" }""") }'],
    ["a directive", "query Q @live { a }"],
  ])("accepts %s", (_name, doc) => {
    expect(isGraphqlQueryOnly(doc)).toBe(true);
  });
  it.each([
    ["a mutation", "mutation { issueDelete(id: 1) { success } }"],
    ["a subscription", "subscription { issues { id } }"],
    ["a mutation after a query", "query { a } mutation { b }"],
    ["a type definition", "type X { a: Int }"],
    ["a schema definition", "schema { query: Q }"],
    ["fragments only", "fragment F on X { a }"],
    ["an unclosed selection", "{ a"],
    ["an extra brace", "query { a }}"],
    ["mismatched brackets", "query { a(b: 1 }"],
    ["an unterminated string", 'query { a(b: "x) }'],
    ["an empty document", "   "],
    ["a non-string", { query: "{ a }" }],
    ["a top-level stray token", "$x { a }"],
    ["a document over the body limit", `{ ${"a ".repeat(FETCH_LIMITS.bodyMaxChars)} }`],
  ])("refuses %s", (_name, doc) => {
    expect(isGraphqlQueryOnly(doc)).toBe(false);
  });
});

describe("checkFetchRequest", () => {
  it("builds the HTTPS URL with an encoded query string, and no token", () => {
    const req = checkFetchRequest(scope(STRAVA), get("/api/v3/athlete/activities", { query: { after: 1, before: 2, q: "a b&c", ok: true } }));
    expect(req).toEqual({
      url: "https://www.strava.com/api/v3/athlete/activities?after=1&before=2&q=a%20b%26c&ok=true",
      host: "www.strava.com", path: "/api/v3/athlete/activities", method: "GET", body: null,
    });
    expect(Object.isFrozen(req)).toBe(true);
    expect(Object.keys(req!)).not.toContain("authorization");
  });

  it("sends a GraphQL query on a query-only host as JSON", () => {
    const body = { query: "query Q($id: String!) { issue(id: $id) { title } }", variables: { id: "x" }, operationName: "Q" };
    expect(checkFetchRequest(scope(LINEAR), gql(body))?.body).toBe(JSON.stringify(body));
  });

  it("accepts a plain JSON POST body where no matching grant is query-only", () => {
    const post: FetchHostGrant = { host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["POST"] };
    expect(checkFetchRequest(scope(post), { ...get("/api/v3/x"), method: "POST", body: { a: [1, { b: null }] } })?.body).toBe('{"a":[1,{"b":null}]}');
  });

  it.each([
    ["not an object", "GET /api/v3/x"],
    ["an undeclared host", { ...get("/api/v3/x"), host: "evil.example.com" }],
    ["a path outside every prefix", get("/api/v2/x")],
    ["the prefix without its trailing slash", get("/api/v3")],
    ["a traversal out of the prefix", get("/api/v3/../../oauth/token")],
    ["an encoded traversal", get("/api/v3/%2e%2e/oauth")],
    ["a query string in the path", get("/api/v3/x?y=1")],
    ["a method the grant lacks", { ...get("/api/v3/x"), method: "POST", body: {} }],
    ["an unknown method", { ...get("/api/v3/x"), method: "DELETE" }],
    ["a GET with a body", get("/api/v3/x", { body: {} })],
    ["an extra key", get("/api/v3/x", { headers: { Authorization: "x" } })],
    ["a nested query value", get("/api/v3/x", { query: { a: { b: 1 } } })],
    ["a non-finite query value", get("/api/v3/x", { query: { a: Number.NaN } })],
    ["an empty query key", get("/api/v3/x", { query: { "": "a" } })],
    ["too many query entries", get("/api/v3/x", { query: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`k${i}`, i])) })],
    ["a URL over the limit", get(`/api/v3/${"a".repeat(FETCH_LIMITS.urlMaxChars)}`)],
  ])("refuses %s", (_name, params) => {
    expect(checkFetchRequest(scope(STRAVA), params)).toBeNull();
  });

  it.each([
    ["a mutation", gql({ query: "mutation { issueDelete(id: 1) { success } }" })],
    ["a query smuggling a mutation", gql({ query: "query { a } mutation { b }" })],
    ["a body that is not GraphQL", gql({ anything: 1 })],
    ["an extra body key", gql({ query: "{ a }", extensions: {} })],
    ["variables that are not an object", gql({ query: "{ a }", variables: [1] })],
    ["a POST without a body", { host: "api.linear.app", path: "/graphql", method: "POST" }],
    ["a body with a function", gql({ query: "{ a }", variables: { f: () => 1 } })],
    ["a body with a Date", gql({ query: "{ a }", variables: { d: new Date(0) } })],
    ["a body over the limit", gql({ query: "{ a }", variables: { x: "a".repeat(FETCH_LIMITS.bodyMaxChars) } })],
    ["a GraphQL GET", { host: "api.linear.app", path: "/graphql", method: "GET", query: { query: "{ a }" } }],
  ])("on a query-only host, refuses %s", (_name, params) => {
    expect(checkFetchRequest(scope(LINEAR), params)).toBeNull();
  });
});

describe("keys and responses", () => {
  it("accepts keys of 1..64 letters, digits, dot, underscore, hyphen", () => {
    expect(["a", "activities", "week-1.page_2", "x".repeat(64)].every(isFetchKey)).toBe(true);
    expect(["", "x".repeat(65), "a b", "a/b", undefined, 3].some(isFetchKey)).toBe(false);
  });

  it("returns status and JSON, deep-frozen, for 2xx and 4xx other than 401 and 407", () => {
    const ok = acceptFetchResponse(200, '[{"name":"Ride","tags":["a"]}]', 256)!;
    expect(ok).toEqual({ status: 200, json: [{ name: "Ride", tags: ["a"] }] });
    expect(Object.keys(ok)).toEqual(["status", "json"]);
    expect([Object.isFrozen(ok), Object.isFrozen(ok.json), Object.isFrozen((ok.json as { tags: string[] }[])[0]!.tags)]).toEqual([true, true, true]);
    expect(acceptFetchResponse(404, '{"message":"Not Found"}', 1)).toEqual({ status: 404, json: { message: "Not Found" } });
    expect(acceptFetchResponse(429, "{}", 1)).toEqual({ status: 429, json: {} });
  });

  it.each([
    ["a 401 (the engine refreshes, then reconnect)", 401, "{}"],
    ["a 407", 407, "{}"],
    ["a redirect", 302, "{}"],
    ["a 5xx", 503, "{}"],
    ["a 1xx", 100, "{}"],
    ["a non-JSON body", 200, "<html>"],
    ["no body", 200, null],
    ["a fractional status", 200.5, "{}"],
  ])("returns nothing for %s", (_name, status, body) => {
    expect(acceptFetchResponse(status, body, 512)).toBeNull();
  });

  it("drops a body past maxResponseKb, counted in UTF-8 bytes, and never allows more than 512 KB", () => {
    const kb = (n: number) => `"${"a".repeat(n * 1024 - 2)}"`;
    expect(acceptFetchResponse(200, kb(1), 1)).not.toBeNull();
    expect(acceptFetchResponse(200, kb(2), 1)).toBeNull();
    expect(acceptFetchResponse(200, `"${"é".repeat(600)}"`, 1)).toBeNull(); // 602 chars, 1202 bytes
    expect(acceptFetchResponse(200, kb(513), 9999)).toBeNull();
  });
});

describe("OAUTH_PROVIDERS (the registry's public part)", () => {
  it("is frozen and lists Strava as a direct provider with the user's client id and secret, no PKCE, one read-only scope and one GET host", () => {
    expect(Object.isFrozen(OAUTH_PROVIDERS) && Object.isFrozen(OAUTH_PROVIDERS.strava!.hosts[0])).toBe(true);
    expect(OAUTH_PROVIDERS.strava).toEqual({
      flow: "direct",
      clientId: "user",
      clientSecret: "user",
      pkce: "none",
      scopes: ["activity:read"],
      hosts: [{ host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["GET"] }],
    });
  });

  it("lists Linear as a broker provider with `read` and one query-only GraphQL POST host", () => {
    expect(Object.keys(OAUTH_PROVIDERS)).toEqual(["strava", "linear", "github", "spotify"]);
    expect(Object.isFrozen(OAUTH_PROVIDERS.linear!.hosts[0])).toBe(true);
    expect(OAUTH_PROVIDERS.linear).toEqual({
      flow: "broker",
      scopes: ["read"],
      hosts: [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }],
    });
    const scope = { hosts: [...OAUTH_PROVIDERS.linear!.hosts], maxResponseKb: 64, perHour: 60 };
    const at = { host: "api.linear.app", path: "/graphql", method: "POST" } as const;
    expect(checkFetchRequest(scope, { ...at, body: { query: "{ viewer { id } }" } })?.url).toBe("https://api.linear.app/graphql");
    expect(checkFetchRequest(scope, { ...at, body: { query: "mutation { issueArchive(id: \"x\") { success } }" } })).toBeNull();
    expect(checkFetchRequest(scope, { ...at, method: "GET" })).toBeNull();
  });

  it("lists GitHub as a broker provider with no scopes and one query-only GraphQL POST, and nothing beside it", () => {
    expect(OAUTH_PROVIDERS.github).toEqual({
      flow: "broker",
      scopes: [],
      hosts: [{ host: "api.github.com", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }],
    });
    const scope = { hosts: [...OAUTH_PROVIDERS.github!.hosts], maxResponseKb: 512, perHour: 120 };
    const url = (path: string, method: "GET" | "POST", query = "{ viewer { login } }") =>
      checkFetchRequest(scope, { host: "api.github.com", path, method, ...(method === "POST" ? { body: { query } } : {}) })?.url ?? null;
    expect(url("/graphql", "POST")).toBe("https://api.github.com/graphql");
    expect(url("/graphql", "POST", 'mutation { closePullRequest(input: { pullRequestId: "x" }) { clientMutationId } }')).toBeNull();
    expect(url("/graphql", "GET")).toBeNull();
    for (const sibling of ["/search/commits", "/search/code", "/user", "/user/repos", "/repos/acme/app/contents/README.md", "/graphqlx"]) {
      expect([sibling, url(sibling, "GET"), url(sibling, "POST")]).toEqual([sibling, null, null]);
    }
  });

  it("lists Spotify as a direct provider with the user's client id, one scope and a GET on recently-played, and nothing beside it", () => {
    expect(OAUTH_PROVIDERS.spotify).toEqual({
      flow: "direct",
      clientId: "user",
      scopes: ["user-read-recently-played"],
      hosts: [{ host: "api.spotify.com", pathPrefix: "/v1/me/player/recently-played", methods: ["GET"] }],
    });
    const scope = { hosts: [...OAUTH_PROVIDERS.spotify!.hosts], maxResponseKb: 512, perHour: 60 };
    const url = (path: string) => checkFetchRequest(scope, { host: "api.spotify.com", path, method: "GET", query: { limit: 50 } })?.url ?? null;
    expect(url("/v1/me/player/recently-played")).toBe("https://api.spotify.com/v1/me/player/recently-played?limit=50");
    for (const sibling of ["/v1/me", "/v1/me/player", "/v1/me/player/currently-playing", "/v1/me/player/recently-playedx", "/v1/me/top/tracks"]) expect([sibling, url(sibling)]).toEqual([sibling, null]);
    expect(checkFetchRequest(scope, { host: "api.spotify.com", path: "/v1/me/player/recently-played", method: "POST", body: {} })).toBeNull();
  });

  it("the user's own client goes with the direct flow and the broker with Cadence's; a secret never comes without an id", () => {
    for (const [id, e] of Object.entries(OAUTH_PROVIDERS)) {
      expect([id, e.flow]).toEqual([id, e.clientId === "user" ? "direct" : "broker"]);
      if (e.clientSecret) expect([id, e.clientId]).toEqual([id, "user"]);
      // Without PKCE only a client secret ties a code to the app that asked for it.
      if (e.pkce === "none") expect([id, e.flow === "broker" || e.clientSecret === "user"]).toEqual([id, true]);
    }
    expect(Object.keys(OAUTH_PROVIDERS).filter((id) => OAUTH_PROVIDERS[id]!.clientId)).toEqual(["strava", "spotify"]);
    expect(Object.keys(OAUTH_PROVIDERS).filter((id) => OAUTH_PROVIDERS[id]!.clientSecret)).toEqual(["strava"]);
  });

  it("holds only hosts and prefixes an extension could legally declare", () => {
    // Only GitHub has no scopes: its permissions are set in the app's registration.
    expect(Object.keys(OAUTH_PROVIDERS).filter((id) => OAUTH_PROVIDERS[id]!.scopes.length === 0)).toEqual(["github"]);
    for (const entry of Object.values(OAUTH_PROVIDERS)) {
      for (const h of entry.hosts) {
        expect(hostProblem(h.host)).toBeNull();
        expect(isCleanPath(h.pathPrefix)).toBe(true);
        if (h.graphql) expect(h.methods).toEqual(["POST"]);
      }
    }
  });
});

describe("checkFollowUp (SDK 1.6.0): all or nothing", () => {
  const q = (key: unknown, path = "/api/v3/athlete") => ({ capability: "network.fetch", key, params: get(path) }) as never;
  it("returns the list when every query is one the first round could have made, under new keys", () => {
    const next = [q("b"), q("c")];
    expect(checkFollowUp(scope(STRAVA), [q("a"), { capability: "storage.kv", key: "b" }], next)).toBe(next);
    expect(checkFollowUp(scope(STRAVA), [q("a")], [])).toEqual([]);
    expect(checkFollowUp(null, [], [])).toEqual([]);
  });
  it("refuses the whole list for one bad query, or without a grant", () => {
    for (const bad of [q("a"), q("b"), q(undefined), q("x y"), q("c", "/oauth/token"), { capability: "storage.kv" } as never, null as never]) {
      expect(checkFollowUp(scope(STRAVA), [q("a")], [q("b"), bad])).toBeNull();
    }
    for (const list of [null, undefined, {}, "x"]) expect(checkFollowUp(scope(STRAVA), [], list)).toBeNull();
    expect(checkFollowUp(undefined, [], [q("a")])).toBeNull();
  });
});
