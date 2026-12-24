# @cadence-day/extensions-check

The manifest validator (`validateManifest`), the source scan (`scanSources`),
`checkPackageJson` and `checkPackage`: the "never" list of the extensions PRD
as code. Built to `dist/` (JavaScript plus `.d.ts`). Every rule has a failing case in `__tests__/`.

Since SDK 1.1.0 it also validates `detailWindow` (same kinds and maximum as
`window`, and at least as wide) and extra `locales` tables (BCP 47 tag,
strings only, keys `en` has). `capabilityWidenings(previous, next)` lists
what a manifest asks for beyond the previously approved one, counting
`window` and `detailWindow` separately; the app's capability diff (B3) and
its subset check use it.

Since SDK 1.2.0 it checks provider extensions (PRD §11.1). Pass the provider
registry: `validateManifest(m, SDK_VERSION, { providers })` (the CLI passes the
SDK's `OAUTH_PROVIDERS`; the app gate passes its engine's). Without one, every
provider is `provider-unknown`.

| Code | Rule |
| --- | --- |
| `fetch-needs-oauth` | 1: `network.fetch` needs `auth.oauth` |
| `fetch-outside-registry` | 2: every host, prefix and method inside the provider's registry entry; `query-only` kept |
| `fetch-with-sensor-data` | 3: no `health.hourly`, `location.segments` or `calendar.events` beside `network.fetch` |
| `oauth-scope-not-allowed` | 4: only the registry's read-only scopes |
| `provider-platform` | 5: `platforms` is exactly `["ios"]` |
| `network-api` | 6: the `fetch` token ban stays (`scanSources`) |
| `oauth-pkce-mismatch` | `pkce` is what the registry says: `"S256"`, or `"none"` for a provider without PKCE (1.6.0) |
| `oauth-client-undeclared` | the client id (and secret) the user enters are in a Keychain data item with the token's values (1.6.0) |
| `engine-too-old` | a provider without scopes or PKCE, or with the user's own client, needs `engine.sdk` with a floor of 1.6.0 |
| `scope-invalid` (empty `scopes`) | `[]` only for a provider whose registry entry has no scopes (`github`) |
| `provider-unknown`, `oauth-flow-mismatch` | the provider is in the registry, with its flow |
| `host-invalid` | exact lower-case HTTPS host: no scheme, port, path, IP address or wildcard |
| `oauth-token-undeclared` | the token is one Keychain data item with the PRD's values |
| `scope-invalid` | shapes: `pkce: "S256"`, flow, scopes, hosts, methods, `maxResponseKb` 1..512, `perHour` 1..120, `auth.oauth` never optional |

`capabilityWidenings` also reports, for `auth.oauth`, another `provider`, a
new scope (`scopes`) and `direct` becoming `broker` (`flow`); for
`network.fetch`, a new host (`hosts`), a prefix outside an approved one
(`pathPrefix`), a new method (`methods`), `query-only` dropped (`graphql`), and
a higher `maxResponseKb` or `perHour`. `broker` becoming `direct`, a narrower
prefix and lower caps are not widenings. The host and path rules are copied
from the SDK so this package keeps no runtime import; a test keeps them equal.

Since SDK 1.3.0 it validates Tier 1 cards and preference gates, and refuses
unknown keys (the JSON Schema's `additionalProperties: false`).

| Code | Rule |
| --- | --- |
| `manifest-unknown-key` | no key outside the schema at the top level, or in `author`, `engine`, a capability, a widget, `detailSheet` or a preference |
| `metric-illegal` | `kind` decides `aggregate` and `renderer` (`METRIC_LEGALITY`); `state` and `events` have no source in v1 |
| `metric-outside-scope` | `source` is `{ type: "capability", id: "health.hourly", metric }`, with `health.hourly` declared and `metric` in its `metrics` |
| `metric-unit-invalid` | `unit` is on the list, or the pair `km`/`mi` or `m`/`ft` |
| `metric-detail-invalid` | `detail` is `{ params? }`, needs `detailSheet`; params are plain JSON within the press limits |
| `metric-invalid` | key pattern, unique among cards and widgets; label 1..24; description 1..120; icon; sizes; `goodDirection`; `precision` (`decimals` 0..3, `decimalsBelowOne` 0..3, a known `rounding`); no unknown card key |
| `preference-gate-invalid` | `gates` is a non-empty list; each gate is exactly one of `{ metric }`, `{ widget }`, `{ card }`; no target twice |
| `preference-gate-unknown` | a gated metric is in the declared `health.hourly` scope; a gated widget or card is declared |
| `manifest-malformed` | (added) a repeated preference key; a `dependsOn` loop |
| `engine-too-old` | `detail`, `precision`, a locale-dependent unit or `gates` need `engine.sdk` with a floor of 1.3.0 |

The Tier 1 tables are copied from the SDK, like the host rules; a test keeps
them equal to the SDK and to the JSON Schema.

Since SDK 1.4.0 it validates the location map's scope.

| Code | Rule |
| --- | --- |
| `scope-invalid` | `location.segments` `fields` is a non-empty list of distinct `radius`, `distance`, `activity`, `segmentTimes` |
| `engine-too-old` | a `day` window or `detailWindow`, or `fields`, on `location.segments` need `engine.sdk` with a floor of 1.4.0 |

`location.segments` now takes a `day` window. `capabilityWidenings` reports
new `fields`. A `detailWindow` going from `lastDays` at the catalogue maximum
(7) to `day` is not a widening: one day inside the same seven days. `LOCATION_FIELDS`
is copied from the SDK; a test keeps it equal to the SDK and to the JSON
Schema.

Since SDK 1.5.0 it validates the gallery fields and `links.open`.

| Code | Rule |
| --- | --- |
| `author-email-invalid` | `author.email` is one plain address (`isPlainEmail`) |
| `reference-invalid` | `reference` is an `https://` URL: not `http:` or another scheme, no credentials, no port, a clean host, no whitespace, at most 2048 characters |
| `manifest-certification` | no `certified`, `certifiedBy` or `verified` key anywhere outside `locales`: a manifest can't certify itself |
| `scope-invalid`, `host-invalid` | `links.open` `hosts` is a non-empty list of `{ host, pathPrefix }`, each host exact (as for `network.fetch`), each prefix clean, none twice |
| `links-with-sensor-data` | no `health.hourly`, `location.segments` or `calendar.events` beside `links.open` |
| `engine-too-old` | `author.email`, `reference` or `links.open` need `engine.sdk` with a floor of 1.5.0 |

`capabilityWidenings` reports, for `links.open`, a new host (`hosts`) and a
prefix outside an approved one (`pathPrefix`). `isPlainEmail` and
`referenceProblem` are copied from the SDK; a test keeps them equal.

Extracted from the app's incubation copy. Entry points: `.`
(`dist/index.js`) and the `cadence-ext-check` bin (`dist/cli.js`).
`npm run ext:manifest` and `npm run ext:scan` run it over every
`extensions/*` (CI).
