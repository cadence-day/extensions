# @cadence-day/extensions-testing

## 0.3.0

### Minor Changes

- 2229d40: `followUp`, also in SDK contract 1.6.0: an optional function on a widget (`followUp(results, ctx)`) or a detail sheet (`followUp(results, ctx, params)`) that returns a second and last round of `network.fetch` queries built from the first round's answers. The engine calls it at most once, checks the whole list with the new `checkFollowUp`, and then runs `select` once with both rounds. A throw or one bad query skips the follow-up; `select` still runs. The fake host plays it. It also follows the engine's new rule for a 401: after a refresh that worked it is a refused permission (`no-data`, still signed in), and only a refused refresh is `unavailable.reconnect`.
- b1c1c6e: SDK contract 1.6.0, additive over 1.5.0 (`contractVersion` stays 1). `OAUTH_PROVIDERS` lists GitHub (flow `broker`, no scopes, one `query-only` `POST` to `api.github.com/graphql`) and Spotify (flow `direct`, scope `user-read-recently-played`, `GET` `api.spotify.com/v1/me/player/recently-played`, the user's own client id). New optional registry fields: `clientId: "user"` and `clientSecret: "user"` (each user registers their own app at the provider and enters these on the phone; the engine keeps them in the Keychain and the extension never sees them) and `pkce: "none"` (the provider has no PKCE, and the manifest says so). `packages/check` and `manifest.schema.json`: `scopes: []` only for a provider whose registry entry has none; `pkce` must match the registry (`oauth-pkce-mismatch`); the user's client id and secret must be a declared Keychain data item (`oauth-client-undeclared`); these providers need `engine.sdk` `^1.6.0`; dropping PKCE is a widening. The testing package adds `githubReplies` and `spotifyReplies`: synthetic answers for the fake provider, permission refusals and rate limits included.
- e3ea59e: **Breaking: how you sign in to Strava.** Each user now signs in with their own Strava app and enters its Client ID and Client Secret on the phone; Cadence's broker is no longer used, and an account connected with 0.1.0 has to be set up again. `OAUTH_PROVIDERS.strava` is flow `direct` with `clientId: "user"`, `clientSecret: "user"` and `pkce: "none"` (Strava has no PKCE), so a manifest for `strava` that says `broker` or `S256` is refused. `@cadence-day/ext-strava` declares both in the Keychain, needs SDK `^1.6.0`, and its README has the setup guide. What it reads from Strava has not changed.

### Patch Changes

- Updated dependencies [2229d40]
- Updated dependencies [b1c1c6e]
- Updated dependencies [e3ea59e]
  - @cadence-day/extensions-sdk@0.3.0

## 0.2.0

### Minor Changes

- c40da94: SDK contract 1.5.0, additive over 1.4.0 (`contractVersion` stays 1): the optional manifest fields `author.email` (one plain address, `isPlainEmail`) and `reference` (one `https://` link to the documentation of the service the extension is built on, `referenceProblem`; a link only, never a network grant), the capability `links.open` (`{ hosts: [{ host, pathPrefix }] }`) and the press action `openLink` (`{ url }`), which `resolvePress` opens only for an `https:` URL on a declared host, inside its prefix at a segment boundary, with no user info, port, query string or fragment, at most 2048 characters (`checkLinkUrl`); anything else is ignored. `packages/check` validates all of it, refuses `certified`, `certifiedBy` and `verified` anywhere in a manifest (a manifest can't certify itself), refuses `links.open` beside sensor capabilities, sets the 1.5.0 floor, and reports a new links host or a wider prefix as a widening. The fake host records `openLink` presses (`linkOpens`) and exposes what the gallery reads (`about`).

### Patch Changes

- 66ca140: `OAUTH_PROVIDERS` lists Linear: flow `broker` (owner decision 9), scope `read`, and one host, `api.linear.app` with prefix `/graphql`, `POST`, `graphql: "query-only"` (PRD 11.6). Data only: no type, rule or contract change, `SDK_VERSION` stays 1.5.0. It mirrors the broker's Linear entry (cadence-app-database PR #30) and the engine registry entry the app adds (cadence-app#2451).
- Updated dependencies [c40da94]
- Updated dependencies [66ca140]
  - @cadence-day/extensions-sdk@0.2.0

## 0.1.0

### Minor Changes

- 6844112: First public release (0.1.0): the SDK types, `defineExtension` and the
  capability catalogue, the fake host and fixtures, and the manifest validator and
  source scan. Published as built JavaScript plus `.d.ts` in `dist/`, with npm provenance.
- c605471: SDK contract 1.4.0, additive. `Map` takes `markers` (with `radiusM` and a colour normalised like `Swatch`), `routes`, `interactive` and `fit`; 1.0.0's `points` still draws, and the caps match the engine's location caps (24 markers, 24 routes, 100 points a route). A new press, `{ action: "openFullscreenMap", params?: { dayOffset?, segment? } }`, opens the engine's full-screen map from the widget or the detail sheet of an extension that declares `location.segments`. `location.segments` takes a `day` window and a `fields` list (`radius`, `distance`, `activity`, `segmentTimes`) that adds `radiusM`, `distanceM`, `activityId` and `activityColor`, and the true `startedAt`/`endedAt` to each segment, with an optional `params.activityId` filter. `format.distance(meters)` and a `measurementSystem` prop write distances like `pickUnit`. The rules are pure functions (`normalizeMapProps`, `mapFit`, `distanceParts`, `formatDistance`, `checkFullscreenMapParams`). The fake host keeps the newest 24 segments as the engine does, projects the new fields, records full-screen map opens and takes a measurement system. The checker validates `fields`, sets an `engine.sdk ^1.4.0` floor for a location day window or fields, and does not count a 7-day `lastDays` detail window turning into `day` as a widening.
- f9bc7e2: SDK contract 1.2.0, additive: provider extensions. The capabilities `auth.oauth` (a registry provider, its read-only scopes, PKCE S256, its flow) and `network.fetch` (exact HTTPS hosts with path prefixes and methods, GraphQL `query-only`, `maxResponseKb` up to 512, `perHour` up to 120), `CapabilityQuery.key` with `results["network.fetch"][key]` as `{ status, json }`, `encrypted: "keychain"`, and the closed `EmptyReason` set with `unavailable.reconnect` and `unavailable.disabled`. The SDK exports the registry's public part (`OAUTH_PROVIDERS`: Strava) and the request rules as pure functions (`checkFetchRequest`, `acceptFetchResponse`, `isGraphqlQueryOnly`, `hostProblem`). The checker enforces PRD 11.1 rules 1 to 6 (fetch needs OAuth, registry hosts and scopes only, no health, location or calendar beside fetch, iOS only, the `fetch` token ban) plus the token's Keychain data item, takes the registry as `{ providers }`, and `capabilityWidenings` reports a new provider, scope, host, prefix, method, a dropped `query-only`, higher caps and `direct` becoming `broker`. The fake host plays the provider account (connected, disconnected, reconnect, one refresh on a 401), attaches a token the extension never sees, and honours the kill switch.
- 3e7d55d: SDK contract 1.1.0, additive: declarative presses (`onPress: { action: "openDetail" | "setParams", params }` on `Button` and `Card`), a per-surface `detailWindow` and the `dayOffset` param for `day` windows, a data-fed `Swatch` (and `Row.swatch`), `t(key, vars)` from the manifest's `locales` with extra locale tables, and the rules as pure functions (`clampWindow`, `clampDayOffset`, `resolvePress`, `normalizeSwatchColor`, `createTranslator`). The fake host gains engine projection from `sources`, a detail-sheet harness (`openDetail`, `setParams`, presses) and `t`; it no longer calls `select` when nothing a query asked for came back, as the engine does. The checker validates `detailWindow` and extra locales, and exports `capabilityWidenings` for the app's capability diff.
- 93ca78a: SDK contract 1.3.0, additive: Tier 1 cards and preferences. `timesliceMetrics` is typed (`TimesliceMetricDefinition`) and checked: kind, aggregate and renderer legality (`METRIC_LEGALITY`), `source.metric` inside the declared `health.hourly` scope, label length, the unit list, unique keys. A card can open the detail sheet (`detail: { params }`, `metricPress`), set its rounding (`precision`, `roundMetric`) and use a locale-dependent unit (`{ metric: "km", imperial: "mi" }`, `pickUnit`). A preference declares what it switches off (`gates`: a metric, a widget or a card; `effectivePreferences`, `preferenceGates`, `gateScope`), and components receive a read-only `preferences` prop. On the detail surface `lastDays` now ends on the detail day instead of today (still cut at now; unchanged when opened from today). The checker refuses unknown manifest keys, as the JSON Schema does, repeated preference keys, `dependsOn` loops, and 1.3.0 fields on an engine range below 1.3.0. The fake host applies the gates, presses and formats Tier 1 cards (`metricCards`, `pressMetric`, `formatMetric`, `setPreference`) and anchors `lastDays` like the engine.

### Patch Changes

- Updated dependencies [6844112]
- Updated dependencies [c605471]
- Updated dependencies [f9bc7e2]
- Updated dependencies [3e7d55d]
- Updated dependencies [93ca78a]
  - @cadence-day/extensions-sdk@0.1.0
