# @cadence-day/extensions-testing

A fake engine host for extension tests: `createFakeHost(definition, options)`
resolves only declared and granted capabilities, supplies `ui` and `format`,
and builds the element the real host would render. Synthetic fixtures live in
`fixtures/` (`day-peek` is the good example and ships; the `bad-*` fixtures
are for `packages/check` tests and never ship).

Extracted unchanged from the app's incubation copy. Entry point: `.`
(`src/index.ts`). `npm run ext:fake-host` runs the fake-host tests (CI).
