# @cadence-day/ext-location

## 0.1.2

### Patch Changes

- Updated dependencies [2229d40]
- Updated dependencies [b1c1c6e]
- Updated dependencies [e3ea59e]
  - @cadence-day/extensions-sdk@0.3.0

## 0.1.1

### Patch Changes

- Updated dependencies [c40da94]
- Updated dependencies [66ca140]
  - @cadence-day/extensions-sdk@0.2.0

## 0.1.0

### Minor Changes

- c605471: Location moves to SDK 1.4.0. The widget draws stays as markers with their radius and journeys as routes in the activity colour, as a non-interactive thumbnail fitted to everything, filtered to the fragment's activity; tapping the map opens the engine's full-screen map, and a "Journey" button opens the sheet. The sheet reads a `day` window (so a busy week no longer loses older segments to the newest-24 cut), writes true start and end times and distances with `format.distance`, steps across empty days, and has an "Open map" button that opens the full-screen map on its day and segment. User-facing text says "fragment", never "hour".
- 746f086: New package `@cadence-day/ext-location`, the Location reference extension on
  SDK 1.3.0: the `map` widget (half, Tier 2, the SDK `Map` primitive; the
  hour's stays as centroids and journeys as paths, the six longest of each, as
  today's timeslice thumbnail; a tap opens the journey) and the `journey`
  detail sheet (one day's stays and journeys, the focused one on a `Map`, with
  Previous and Next segment and day buttons stepping `{ dayOffset, segment }`
  across segments and days within the seven days ending on the fragment's day).
  The "Show the map on a fragment" preference gates the widget. Over
  `location.segments` only (`path`, `fragment` window, `lastDays` 7 detail
  window), with synthetic fixtures, English locales and fake-host tests in
  three time zones. Versioned on its own, outside the SDK's fixed group.

### Patch Changes

- Updated dependencies [6844112]
- Updated dependencies [c605471]
- Updated dependencies [f9bc7e2]
- Updated dependencies [3e7d55d]
- Updated dependencies [93ca78a]
  - @cadence-day/extensions-sdk@0.1.0
