# @cadence-day/extensions-testing

A fake engine host for extension tests: `createFakeHost(definition, options)`
resolves only declared and granted capabilities, supplies `ui` and `format`,
and builds the element the real host would render. Synthetic fixtures live in
`fixtures/` in the repository (`day-peek` is the good example; the `bad-*`
fixtures are for `packages/check` tests). Fixtures are not in the npm package.

Extracted unchanged from the app's incubation copy. Entry point: `.`
(`dist/index.js`, built from `src/`). `npm run ext:fake-host` runs the fake-host tests (CI).
