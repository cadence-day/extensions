---
"@cadence-day/ext-location": minor
---

Location moves to SDK 1.4.0. The widget draws stays as markers with their radius and journeys as routes in the activity colour, as a non-interactive thumbnail fitted to everything, filtered to the fragment's activity; tapping the map opens the engine's full-screen map, and a "Journey" button opens the sheet. The sheet reads a `day` window (so a busy week no longer loses older segments to the newest-24 cut), writes true start and end times and distances with `format.distance`, steps across empty days, and has an "Open map" button that opens the full-screen map on its day and segment. User-facing text says "fragment", never "hour".
