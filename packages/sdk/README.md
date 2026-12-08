# @cadence-day/extensions-sdk

The Cadence extensions SDK: the contract types (`ExtensionManifest`,
`SdkUi`, the capability catalogue, widget and detail-sheet shapes),
`defineExtension`, `CONTRACT_VERSION` and `SDK_VERSION`, plus the manifest
JSON Schema (`manifest.schema.json`).

Extracted from the app's incubation copy (`extensions/_sdk/` in
cadence-day/cadence-app). Types, `defineExtension`, and the contract's rules
as pure functions: no app import, no native import, no I/O, no clock.
Published to npm as built JavaScript and `.d.ts` (`dist/`), `0.x`, with provenance.

`SDK_VERSION` is the contract version that `engine.sdk` ranges are checked
against (`1.4.0`); the npm version is separate and stays `0.x`.
`CONTRACT_VERSION` (the manifest format) stays `1`: each minor only adds.

## What 1.1.0 adds (additive over 1.0.0)

| Area | Types | Rule (shared by the engine and the fake host) |
| --- | --- | --- |
| Presses | `PressAction`, `ButtonProps`, `Card.onPress` | `checkPress`, `resolvePress` |
| Per-surface windows | `CapabilityScope[...].detailWindow`, `Surface` | `windowFor`, `windowWidth` |
| Which day | `WindowParams.dayOffset` (and `days`) | `clampDayOffset`, `clampWindow`, `startOfLocalDay`, `CAPABILITY_MAX_DAYS` |
| Swatch | `SdkUi.Swatch`, `Row.swatch`, `SwatchValue` | `normalizeSwatchColor` |
| Strings | `SdkTranslate`, `t` on widget and detail props, extra `locales` | `createTranslator`, `interpolate` |

`IssueCode` gains `press-invalid`, recorded by the engine, never by an
extension.

## What 1.2.0 adds (additive over 1.1.0)

Provider extensions (PRD §11.1): the user's own account at a provider Cadence
registered, read through requests the engine makes.

| Area | Types | Rule (shared by the engine and the fake host) |
| --- | --- | --- |
| Capabilities | `CapabilityId` gains `auth.oauth` (`OAuthScope`) and `network.fetch` (`FetchScope`, `FetchHostGrant`) | `packages/check` rules 1 to 6 |
| Registry | `OAuthProviderEntry`, `OAuthProviderRegistry` | `OAUTH_PROVIDERS` (public part; Strava) |
| Queries | `CapabilityQuery.key`, `FetchParams` | `checkFetchRequest`, `isFetchKey`, `FETCH_KEY`, `isGraphqlQueryOnly`, `hostProblem`, `isCleanPath`, `pathWithin` |
| Results | `CapabilityResults["network.fetch"][key]` is a `FetchResponse` (`{ status, json }`) | `acceptFetchResponse`, `FETCH_LIMITS` |
| Reasons | `EmptyReason`, with `unavailable.reconnect` and `unavailable.disabled` | |
| Data | `CollectedItem.encrypted` gains `"keychain"` | |

The token never reaches an extension: not in props, results, state or
`reportIssue`. Extension code still may not contain `fetch`.

## What 1.3.0 adds (additive over 1.2.0)

Gaps found while building the Health extension: Tier 1 cards become a typed,
checked contract, and preferences say what they switch off.

| Area | Types | Rule (shared by the engine and the fake host) |
| --- | --- | --- |
| Tier 1 cards | `TimesliceMetricDefinition` (was `Record<string, unknown>`), `MetricKind`, `MetricAggregate`, `MetricRenderer`, `MetricUnit`, `MetricCapabilitySource` | `METRIC_LEGALITY`, `isLegalMetric`, `METRIC_UNITS`, `METRIC_KEY`, `METRIC_SOURCES`; `packages/check` enforces the rest |
| A card opens the sheet | `TimesliceMetricDefinition.detail` (`MetricDetail`: `{ params? }`) | `metricPress`, then `resolvePress` |
| Number display | `MetricPrecision` (`decimals`, `decimalsBelowOne`, `rounding`), `MetricRounding` | `roundMetric`, `roundTo` |
| Locale-dependent unit | `LocalizedUnit` (`{ metric: "km", imperial: "mi" }`), `MeasurementSystem` | `pickUnit`, `usesImperialUnits`, `UNIT_PAIRS` |
| Preference gating | `PreferenceDeclaration.gates`, `PreferenceGate` (`{ metric }`, `{ widget }`, `{ card }`) | `effectivePreferences`, `preferenceGates`, `gateScope` |
| Preferences in components | `preferences: PreferenceValues` on widget and detail props (read-only) | `effectivePreferences` |
| `lastDays` on the detail sheet | `WindowParams.days`, `DetailContext` | `clampWindow`: on the detail surface `lastDays` ends on the detail day |

An extension that uses `detail`, `precision`, a `LocalizedUnit` or `gates`
declares `engine.sdk: "^1.3.0"`; `packages/check` refuses a lower floor
(`engine-too-old`), because an older app would ignore them.

**`lastDays` anchor: why not `DetailContext.nowMs`.** A sheet opened from a
past fragment wants the days up to that fragment. With a clock, it could only
draw the days the engine chose (ending today), and the oldest days it wanted
would still fall outside the window. Anchoring keeps the width and the cut at
now, so it never widens a grant, and extension code stays clock-free. Opened
from today, nothing changes; widgets still count back from now.

## What 1.4.0 adds (additive over 1.3.0)

Gaps found while building the Location extension: the map the app already
draws, the full-screen map, and the segment fields the app already stores.

| Area | Types | Rule (shared by the engine and the fake host) |
| --- | --- | --- |
| Map | `MapProps` (`markers`, `routes`, `interactive`, `fit`; `points` still works), `MapMarker`, `MapRoute`, `MapFit` | `normalizeMapProps`, `normalizeMapColor`, `mapFit`, `MAP_LIMITS`, `MAP_MIN_SPAN_M` |
| Full-screen map | `PressAction` gains `openFullscreenMap` with `FullscreenMapParams` (`{ dayOffset?, segment? }`) | `checkPress`, `checkFullscreenMapParams`, `resolvePress` (`PressSite.hasMap`) |
| Location day window | `location.segments` takes `window` and `detailWindow` of kind `day` | `clampWindow` |
| Segment fields | `location.segments` `fields` (`LocationField`), `LocationSegment` (`radiusM`, `distanceM`, `activityId`, `activityColor`, `startedAt`, `endedAt`), `LocationParams.activityId`, `TimesliceWidgetContext.activityId` | `LOCATION_FIELDS` |
| Distances | `SdkFormat.distance`, `measurementSystem` on widget and detail props | `distanceParts`, `formatDistance` (same switch and units as `pickUnit`) |

Map rules:

- A colour is normalised like `Swatch`; absent or undrawable draws the
  `activity` token (the fragment's activity colour).
- Points off the globe or not finite are dropped, and so is a route left with
  fewer than 2 points. A radius counts only when finite and above 0.
- At most 24 markers and 24 routes (the first kept) and 100 points a route
  (spread evenly, both ends kept): the engine's location caps, so one query's
  rows always fit.
- `interactive` is true unless it is `false`. `fit` (`all`, `markers`,
  `routes`) frames that set, or everything when it is empty, markers grown by
  their radius, never under 300 m across.
- `points` is read only when neither `markers` nor `routes` is given: one
  point is a marker, two or more one route.

`openFullscreenMap` works on the widget and the detail sheet of an extension
that declares and was granted `location.segments`, and does nothing in sample
mode. From the sheet, the engine closes the sheet first.

Distances: metric below 1 km in whole metres, below 10 km with one decimal,
then whole km; `us` and `uk` below 0.1 mi in whole feet, below 10 mi with one
decimal, then whole miles. A value that rounds up to the next unit is written
in it ("1.0 km").

An extension that declares a `day` window or `fields` on `location.segments`
declares `engine.sdk: "^1.4.0"`; `packages/check` refuses a lower floor
(`engine-too-old`). Reading `format.distance` or `measurementSystem` needs no
floor, but both are optional: guard with `?.` on an older engine.

The doc comments in `src/types.ts`, `src/rules.ts`, `src/tier1.ts` and
`src/map.ts` are the contract.

Entry points: `.`, `./types`, `./manifest.schema.json` (all under `dist/`).
