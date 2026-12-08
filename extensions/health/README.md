# @cadence-day/ext-health

The Health reference extension for Cadence: your Apple Health totals next to
the hour you logged, one card per metric, and the last seven days of any
metric in a detail sheet. It is the reference for the zero-code route: its
cards are Tier 1 `timesliceMetrics` that the app draws, so the only component
it ships is the detail sheet, built from SDK primitives.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Tier 1 cards (square, no component) | one per metric, `ext.health.<metric>` | The fragment's hour for that metric, drawn by the app's `stat` family (heart rate: `stat-range`, average with low and high). No card when the hour has no value (absence is silent). Each card has its own toggle. |
| Detail sheet | `history` | Seven local days of one metric, ending on the fragment's day: `Bars` for totals, a `Sparkline` for averages, and a daily average. One day is in focus, with its hours and, for workouts, each workout's type, minutes, distance and kcal. "Previous metric" and "Next metric" step through the metrics that have data; "Previous day" and "Next day" step the focus within the seven days. Every step is a `setParams` press, disabled at the clamp. |

The 13 metrics, in the order the sheet steps through them:

| Metric | Card | Unit | A day is |
| --- | --- | --- | --- |
| `heartRate` | range, mean | bpm (shown without unit, like today's grid) | average of the hours, with low and high |
| `steps` | count, sum | steps (shown without unit) | total |
| `activeEnergy` | quantity, sum | kcal | total |
| `sleep` | duration, sum | min | total minutes asleep in the day's hours |
| `workouts` | duration, sum | min | total, with each workout that started that day |
| `mindfulMinutes` | duration, sum | min | total |
| `distanceWalkingRunning` | quantity, sum | km, or mi where the app reads miles | total |
| `distanceCycling` | quantity, sum | km, or mi | total |
| `flightsClimbed` | count, sum | floors (shown without unit) | total |
| `exerciseMinutes` | duration, sum | min | total |
| `standHours` | count, sum | h | total |
| `restingHeartRate` | level, mean | bpm (shown without unit) | average |
| `heartRateVariability` | level, mean | ms | average |

Numbers, durations and dates go through the engine's `format`, so the app
decides digit grouping and how a duration reads. Distance has one decimal,
two below one; workout types are named from Health's activity-type number
(`locales/en.json`, "Workout" when unknown).

Sample mode (the gallery preview) draws a synthetic week from
`src/fixtures.ts`; nothing there comes from a real Health store. The app
generates the cards' own samples from `kind` and `unit`.

## What it asks for

```json
{ "id": "health.hourly", "scope": { "metrics": ["heartRate", "…all 13"], "window": { "kind": "fragment" }, "detailWindow": { "kind": "lastDays", "max": 7 } } }
```

One request, behind the app's `healthKit` flag, iOS only, built against SDK
`^1.1.0`. Cards read the fragment (`window`); the detail sheet reads the last
seven days (`detailWindow`). The data stays where it is today: hourly
aggregates in the app's device-only store, outside backup, until you delete
them, deletable and exportable from the extension's settings. No raw sample,
route, source or sleep stage reaches the extension, and it has no
`storage.kv`, no network and no native access.

## What the engine does for it

These are app behaviours this package relies on; the SDK has no field for
them yet (see the PR that added this package):

- **A card opens the sheet on its metric.** A tap on a health card opens
  `history` with `detailParamsFor(metric)`, that is `{ metric }`.
- **A toggle hides its metric.** Each preference has the key of the metric
  and card it controls; while it is off, the card is absent and the metric is
  left out of `health.hourly`, so the sheet steps past it.
- **A card reads its row.** `health.hourly` returns a list of rows;
  `readHour(rows, metric, fragmentStartMs)` is the projection a Tier 1 card
  needs, and `formatMetric` writes it the way the sheet does.

## Layout

```
manifest.json      the manifest (cadence-ext-check validates it), with the 13 timesliceMetrics
locales/en.json    English strings, the same table as manifest.locales.en (read through `t`)
src/index.ts       defineExtension: manifest, no Tier 2 widget, the detail sheet
src/detail.tsx     the history detail sheet
src/history.ts     pure logic: days, focus, clamp, stepping
src/metrics.ts     pure logic: the 13 metrics, reading rows, formatting
src/fixtures.ts    synthetic sample data
__tests__/         tests on the fake host (@cadence-day/extensions-testing)
```

## Develop

From the repository root:

```bash
npm ci --ignore-scripts && npm run build
npm test -w extensions/health          # runs in UTC, America/New_York and Asia/Kolkata
npm run check:manifest && npm run check:scan
```

## Versioning

This package versions on its own, outside the SDK's fixed group, starting at
`0.x`. The app pins the manifest's `version` in `approved-extensions.json`.
`manifest.json` follows `package.json`, copied by the Version packages PR.
Every change carries a changeset (`npm run changeset`).

## Licence

Apache-2.0, see [LICENSE](LICENSE).
