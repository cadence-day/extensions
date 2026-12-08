# @cadence-day/ext-location

The Location reference extension for Cadence: a map of where you were in the
hour you logged, and that day's journey, segment by segment. It is the
reference for a widget drawn with the SDK `Map` primitive: one capability,
one Tier 2 widget, one detail sheet, one preference, SDK primitives only.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Widget (half, Tier 2) | `map` | Where the hour held a stay, its centroid; where it held a journey, its path; both when it held both. Like today's thumbnail, it keeps the six longest stays (by time) and the six longest journeys (by distance), and drops a stay with no centroid or a journey with no point. Nothing at all when the hour has nothing to draw. A tap opens the journey sheet. |
| Detail sheet | `journey` | One local day: the focused segment on a `Map`, then the day's stays and journeys with their times and durations, the hour's own marked "This hour" and the focused one in the accent colour. It opens on the fragment's day with the fragment's segment in focus. "Previous segment" and "Next segment" move the focus, on to the day before or after at either end of a day (a stay across midnight is stepped onto once); "Previous day" and "Next day" step within the seven days ending on the fragment's day and never later. Every step is a `setParams` press (`{ dayOffset, segment? }`), disabled at the clamp. |
| Preference | `showMap` | "Show the map on a fragment", on by default. It `gates` the `map` widget: while it is off, the widget is absent from the sheet and from edit mode, and capture carries on (capture is the extension's own switch, drawn by the engine). |

The fullscreen map stays the engine's route. No SDK action reaches it yet, so
neither the widget nor the sheet links to it.

Sample mode (the gallery and edit mode previews) draws invented days from
`src/fixtures.ts`: three made-up places in the open sea near 0° N, 0° E.
Nothing there is a real place or comes from a device.

## What it asks for

```json
{ "id": "location.segments", "scope": { "precision": "path", "window": { "kind": "fragment" }, "detailWindow": { "kind": "lastDays", "max": 7 } } }
```

One request, behind the app's `map` flag, iOS only, built against SDK
`^1.3.0` (for `gates`). The widget reads the fragment (`window`). The sheet
reads the seven days ending on the fragment's day (`detailWindow`, anchored
on the detail day since SDK 1.3.0, still cut at now), narrowed with `days` to
start on the chosen day, so the engine's row cap is spent on that day and the
ones after it. The engine hands over kind, times, a stay's centroid and a
capped path; never an id, a geohash, a raw fix or anything after now.

What it collects is what the app keeps today, on this phone only, outside
backup, with no server copy (`appPrivacy: []`):

| Item | Store | Retention | Delete | Export |
| --- | --- | --- | --- | --- |
| `location.segments`: stays and journeys, their points and the fragments they overlap | device SQLite | until you delete it | yes | yes |
| `location.fixes`: raw positions waiting to become a segment | device SQLite | until they become one, or you delete them | yes | no |

Capture, its permission prompt, the "Open Settings" line when access is
denied, the delete row and export are the engine's, drawn from this manifest.
The extension has no `storage.kv`, no network and no native access.

## Layout

```
manifest.json      the manifest (cadence-ext-check validates it)
locales/en.json    English strings, the same table as manifest.locales.en (read through `t`)
src/index.ts       defineExtension: manifest, widget, detail sheet
src/widget.tsx     the map widget
src/detail.tsx     the journey detail sheet
src/segments.ts    pure logic: rows, the thumbnail's caps, the day, focus and stepping
src/fixtures.ts    synthetic sample data
__tests__/         tests on the fake host (@cadence-day/extensions-testing)
```

## Develop

From the repository root:

```bash
npm ci --ignore-scripts && npm run build
npm test -w extensions/location          # runs in UTC, America/New_York and Asia/Kolkata
npm run check:manifest && npm run check:scan
```

## Versioning

This package versions on its own, outside the SDK's fixed group, starting at
`0.x`. The app pins the manifest's `version` in `approved-extensions.json`.
`manifest.json` follows `package.json`, copied by the Version packages PR.
Every change carries a changeset (`npm run changeset`).

## Licence

Apache-2.0, see [LICENSE](LICENSE).
