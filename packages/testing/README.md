# @cadence-day/extensions-testing

A fake engine host for extension tests: `createFakeHost(definition, options)`
resolves only declared and granted capabilities, supplies `ui` and `format`,
and builds the element the real host would render. Synthetic fixtures live in
`fixtures/` in the repository (`day-peek` is the 1.0.0 example, `day-agenda` the 1.1.0 one; the `bad-*`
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

The projections mirror cadence-app `extensions/_engine/host/providers/*`.

Extracted from the app's incubation copy. Entry point: `.`
(`dist/index.js`, built from `src/`). `npm run ext:fake-host` runs the fake-host tests (CI).
