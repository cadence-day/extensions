# @cadence-day/ext-location

The Location reference extension for Cadence: a map of where you were during
the fragment you logged, and that day's journey, segment by segment. It is
the reference for a widget drawn with the SDK `Map` primitive: one
capability, one Tier 2 widget, one detail sheet, one preference, SDK
primitives only. Built against SDK `^1.4.0`.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Widget (half, Tier 2) | `map` | Today's fragment thumbnail. Each stay is a marker with its radius; each journey is a route with a marker at its end; all in the fragment's activity colour (the `activity` token), still (`interactive: false`) and framed to fit everything (`fit: "all"`). Like today's thumbnail it shows only the segments attributed to the fragment's activity (`params.activityId`), keeps the six longest stays (by true duration) and the six longest journeys (by distance), and is absent when there is nothing to draw. Tapping the map opens the engine's full-screen map; "Journey" below it opens the journey sheet. |
| Detail sheet | `journey` | One local day: the focused segment on a `Map`, then the day's stays and journeys with their true start and end, duration, a journey's distance (`format.distance`, in the user's units) and the activity's swatch; the fragment's own segments say "This fragment" and the focused one is in the accent colour. It opens on the fragment's day with the fragment's segment in focus. "Previous segment" and "Next segment" move the focus, on to the day before or after at either end of a day; "Previous day" and "Next day" step within the seven days ending on the fragment's day and never later, empty days included. "Open map" opens the full-screen map on that day and segment. Every step is a `setParams` press (`{ dayOffset, segment? }`), disabled at the clamp. |
| Preference | `showMap` | "Show the map on a fragment", on by default. It `gates` the `map` widget: while it is off, the widget is absent from the sheet and from edit mode, and capture carries on (capture is the extension's own switch, drawn by the engine). |

**Widget tap or sheet.** The map is the target most people will tap, and
today a tap on the thumbnail opens the full-screen map, so the map keeps
doing that (`openFullscreenMap`, no params: the engine's own route, on the
fragment). The journey sheet is new, so it gets a labelled "Journey" button
(the card chrome opens it too). The sheet links back with "Open map", which
opens the full-screen map on the sheet's day and focused segment, closing the
sheet first. Both are one tap from the widget, and nothing a tap did before
changed.

Sample mode (the gallery and edit mode previews) draws invented days from
`src/fixtures.ts`: three made-up places in the open sea near 0° N, 0° E, with
invented activities and colours. Nothing there is a real place or comes from
a device. A press does nothing in sample mode.

## What it asks for

```json
{
  "id": "location.segments",
  "scope": {
    "precision": "path",
    "window": { "kind": "fragment" },
    "detailWindow": { "kind": "day" },
    "fields": ["radius", "distance", "activity", "segmentTimes"]
  }
}
```

One request, behind the app's `map` flag, iOS only. The widget reads the
fragment (`window`). The sheet reads one local day (`detailWindow: day`,
`dayOffset` clamped to the seven days ending on the fragment's day, cut at
now), so the engine's 24-row cap is spent on that day alone: a busy week no
longer loses a day's older segments. The engine hands over kind, times, a
stay's centroid and a capped path, plus the declared fields: a stay's radius,
a journey's distance, the dominant activity's id and colour, and the true
start and end of a segment that runs past the window. Never a segment id, a
timeslice id, a geohash, a raw fix or anything after now.

What it collects is what the app keeps today, on this phone only, outside
backup, with no server copy (`appPrivacy: []`):

| Item | Store | Retention | Delete | Export |
| --- | --- | --- | --- | --- |
| `location.segments`: stays and journeys, their points and the fragments they overlap | device SQLite | until you delete it | yes | yes |
| `location.fixes`: raw positions waiting to become a segment | device SQLite | until they become one, or you delete them | yes | no |

Capture, its permission prompt, the "Open Settings" line when access is
denied, the full-screen map, the delete row and export are the engine's,
drawn from this manifest. The extension has no `storage.kv`, no network and
no native access.

## Layout

```
manifest.json      the manifest (cadence-ext-check validates it)
locales/en.json    English strings, the same table as manifest.locales.en (read through `t`)
src/index.ts       defineExtension: manifest, widget, detail sheet
src/widget.tsx     the map widget
src/detail.tsx     the journey detail sheet
src/segments.ts    pure logic: rows, map shapes, the thumbnail's caps, the day, focus and stepping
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
