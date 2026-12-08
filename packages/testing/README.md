# @cadence-day/extensions-testing

A fake engine host for extension tests: `createFakeHost(definition, options)`
resolves only declared and granted capabilities, supplies `ui` and `format`,
and builds the element the real host would render. Synthetic fixtures live in
`fixtures/` in the repository (`day-peek` is the 1.0.0 example, `day-agenda` the 1.1.0 one, `strava-peek` 1.2.0, `hour-health` 1.3.0; the `bad-*`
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
  (default), `disconnected` (`unavailable.permission`) or `reconnect`
  (`unavailable.reconnect`). `respond(request)` answers each request the
  engine makes: `{ status, json }`, `{ status, text }`, `"network-error"` or
  `"timeout"`.
- Each `network.fetch` query goes through the SDK's `checkFetchRequest`, the
  `perHour` budget, the connection, then `respond`, with `Authorization:
  Bearer <FAKE_ACCESS_TOKEN>` attached by the host only. A 401 refreshes once
  (the token rotates) and retries once; `refresh: "invalid_grant"` or a second
  401 moves to `reconnect`. `acceptFetchResponse` decides what the extension
  gets; results are keyed by the query's `key`.
- `host.provider` exposes `connection`, `requests` (what was sent, header
  included), `refreshes`, `connect()` and `disconnect()`.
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

The projections mirror cadence-app `extensions/_engine/host/providers/*`.

Extracted from the app's incubation copy. Entry point: `.`
(`dist/index.js`, built from `src/`). `npm run ext:fake-host` runs the fake-host tests (CI).
