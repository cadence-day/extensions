---
"@cadence-day/ext-location": minor
---

New package `@cadence-day/ext-location`, the Location reference extension on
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
