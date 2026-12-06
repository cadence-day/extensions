# @cadence-day/extensions-check

The manifest validator (`validateManifest`), the source scan (`scanSources`),
`checkPackageJson` and `checkPackage`: the "never" list of the extensions PRD
as code. Built to `dist/` (JavaScript plus `.d.ts`). Every rule has a failing case in `__tests__/`.

Since SDK 1.1.0 it also validates `detailWindow` (same kinds and maximum as
`window`, and at least as wide) and extra `locales` tables (BCP 47 tag,
strings only, keys `en` has). `capabilityWidenings(previous, next)` lists
what a manifest asks for beyond the previously approved one, counting
`window` and `detailWindow` separately; the app's capability diff (B3) and
its subset check use it.

Extracted from the app's incubation copy. Entry points: `.`
(`dist/index.js`) and the `cadence-ext-check` bin (`dist/cli.js`).
`npm run ext:manifest` and `npm run ext:scan` run it over every
`extensions/*` (CI).
