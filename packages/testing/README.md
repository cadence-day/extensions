# @cadence-day/extensions-testing

A fake engine host for extension tests: `createFakeHost(definition, options)`
resolves only declared and granted capabilities, supplies `ui` and `format`,
and builds the element the real host would render. Synthetic fixtures live in
`fixtures/` in the repository (`day-peek` is the 1.0.0 example, `day-agenda` the 1.1.0 one, `strava-peek` 1.2.0, `hour-health` 1.3.0, `hour-map` 1.4.0, `links-peek` 1.5.0, `github-peek` and `spotify-peek` those providers; the `bad-*`
fixtures are for `packages/check` tests). Fixtures are not in the npm package.

Since SDK contract 1.1.0 it runs the engine's rules, not just the extension:

- `sources` (calendar events, health hours, location segments, kv) are
  projected like the engine does: the surface's window (`window` for widgets,
  `detailWindow` for the sheet) clamped to `now`, `dayOffset` and `days`,
  all-day events dropped, undeclared fields and metrics dropped, row caps,
  frozen copies. `data` still returns results as given, for older tests.
- Like the engine, `select` is not called when nothing a query asked for came
  back: the state is `{ status: "empty", reason: "no-data" }`.
- `renderWidget` passes `t` and, with `hasDetail`, `openDetail`.
- `pressWidget(key, ctx, onPress?)` taps a widget (no `onPress`: the card
  chrome); `openDetail({ context, params, mode })` returns a sheet with
  `state`, `params`, `history`, `queries`, `element()`, `setParams`,
  `press(onPress)` and `close()`. Presses go through the SDK's
  `resolvePress`; a refused one records `press-invalid` in `issues`.
- `now` and `locale` options make all of it deterministic.
- When nothing came back, the state's reason is the first one that is not
  `no-data` (as the app's widget adapter does), so a widget sees
  `unavailable.permission`, `unavailable.reconnect` or `unavailable.disabled`.

Since SDK 1.2.0 it plays a provider account (`fixtures/strava-peek` is the
example):

- `provider: { connection, respond, refresh }`. `connection` is `connected`
  (default), `disconnected` (`unavailable.permission`, also what a user who
  has not entered their own client id gets) or `reconnect`
  (`unavailable.reconnect`). `respond(request)` answers each request the
  engine makes: `{ status, json }`, `{ status, text }`, `"network-error"` or
  `"timeout"`.
- Each `network.fetch` query goes through the SDK's `checkFetchRequest`, the
  `perHour` budget, the connection, then `respond`, with `Authorization:
  Bearer <FAKE_ACCESS_TOKEN>` attached by the host only. A 401 refreshes once
  (the token rotates) and retries once; `refresh: "invalid_grant"` moves to
  `reconnect`. A 401 after a refresh that worked is a refused permission:
  `no-data`, still connected, and not refreshed again. `acceptFetchResponse` decides what the extension
  gets; results are keyed by the query's `key`.
- `host.provider` exposes `connection`, `requests` (what was sent, header
  included), `refreshes`, `connect()` and `disconnect()`.
- `githubReplies` and `spotifyReplies` build those providers' synthetic answers
  for `respond`: `graphql`, `recentlyPlayed`, and the ones that are
  not data: `graphqlRefused` (a 200 with `FORBIDDEN` or `INSUFFICIENT_SCOPES`),
  `forbidden` (a 403), `rateLimited`. A refusal reaches `select` and leaves
  `host.provider.connection` at `connected`. `fixtures/github-peek` and
  `fixtures/spotify-peek` are the examples.
- A widget's or sheet's `followUp` (SDK 1.6.0) runs as in the engine: at most
  once, after a first round that answered something, checked whole by
  `checkFollowUp`. A skipped one records `data-unexpected` in `issues`.
- `disabled: true` is the kill switch: `unavailable.disabled` before any
  request.

Since SDK 1.3.0 it applies preferences and drives Tier 1 cards
(`fixtures/hour-health` is the example):

- `preferences: { key: boolean }` are the stored values; `setPreference(key,
  value)` is the settings switch. `host.preferences` is what components get
  as their read-only `preferences` prop (`effectivePreferences`: defaults,
  `dependsOn`). `host.gates` is what the preferences that are off close.
- A gated widget renders `null` and ignores presses. A gated metric is left
  out of every `health.hourly` query (widgets and the sheet); with none left
  the query answers `no-data`.
- `metricCards()` lists the Tier 1 cards the sheet shows: source capability
  granted, not hidden by a `{ card }` or `{ metric }` gate.
- `pressMetric(key, ctx, mode?)` taps a card: with `detail` it opens the
  sheet with the card's params (`metricPress`, `resolvePress`); a card
  without `detail`, a hidden card or sample mode is `ignored`.
- `formatMetric(key, value)` writes a card's number with its `precision`
  and the unit `pickUnit` chooses for `measurementSystem` (`"metric"`
  default, `"us"`, `"uk"`).
- A `lastDays` `detailWindow` ends on the detail day, as in the engine.

Since SDK 1.5.0 it carries out `openLink` presses against the granted
`links.open` hosts and records them in `linkOpens` (anything outside the grant
is ignored, as in the engine), and `about` shows what the gallery reads from
the manifest: author, email, reference, never a certification.

Since SDK 1.4.0 it plays the map and the segment fields
(`fixtures/hour-map` is the example):

- `location.segments` keeps the newest 24 segments the window overlaps, as
  the engine's query does (`ORDER BY started_at DESC LIMIT 24`), returned
  oldest first. A `day` window is clamped like the other capabilities.
- Declared `fields` add `radiusM` (stays), `distanceM` (journeys),
  `activityId` and `activityColor` (the activity with the most overlap; a
  tie goes to the smaller id) and the true `startedAt`/`endedAt`. Undeclared
  fields never appear. `params.activityId` filters only when `activity` is
  declared. A fixture segment carries them as `radiusM`, `distanceM` and
  `activities: [{ activityId, color, overlapMs }]`.
- `measurementSystem` (default `"metric"`) is passed to widgets and the sheet
  as a prop, and `host.format.distance` writes with it (`createFakeFormat`).
- `openFullscreenMap` presses go through `resolvePress` with `hasMap` (location
  declared and granted). Each one is recorded in `host.mapOpens` (`surface`,
  `params`, the anchor day); from the sheet it closes the sheet first.

The projections mirror cadence-app `extensions/_engine/host/providers/*`.

Extracted from the app's incubation copy. Entry point: `.`
(`dist/index.js`, built from `src/`). `npm run ext:fake-host` runs the fake-host tests (CI).
