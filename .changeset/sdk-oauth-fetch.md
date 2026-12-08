---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/extensions-check": minor
---

SDK contract 1.2.0, additive: provider extensions. The capabilities `auth.oauth` (a registry provider, its read-only scopes, PKCE S256, its flow) and `network.fetch` (exact HTTPS hosts with path prefixes and methods, GraphQL `query-only`, `maxResponseKb` up to 512, `perHour` up to 120), `CapabilityQuery.key` with `results["network.fetch"][key]` as `{ status, json }`, `encrypted: "keychain"`, and the closed `EmptyReason` set with `unavailable.reconnect` and `unavailable.disabled`. The SDK exports the registry's public part (`OAUTH_PROVIDERS`: Strava) and the request rules as pure functions (`checkFetchRequest`, `acceptFetchResponse`, `isGraphqlQueryOnly`, `hostProblem`). The checker enforces PRD 11.1 rules 1 to 6 (fetch needs OAuth, registry hosts and scopes only, no health, location or calendar beside fetch, iOS only, the `fetch` token ban) plus the token's Keychain data item, takes the registry as `{ providers }`, and `capabilityWidenings` reports a new provider, scope, host, prefix, method, a dropped `query-only`, higher caps and `direct` becoming `broker`. The fake host plays the provider account (connected, disconnected, reconnect, one refresh on a 401), attaches a token the extension never sees, and honours the kill switch.
