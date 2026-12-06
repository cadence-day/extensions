# @cadence-day/extensions-check

The manifest validator (`validateManifest`), the source scan (`scanSources`),
`checkPackageJson` and `checkPackage`: the "never" list of the extensions PRD
as code. Built to `dist/` (JavaScript plus `.d.ts`). Every rule has a failing case in `__tests__/`.

Extracted unchanged from the app's incubation copy. Entry points: `.`
(`dist/index.js`) and the `cadence-ext-check` bin (`dist/cli.js`).
`npm run ext:manifest` and `npm run ext:scan` run it over every
`extensions/*` (CI).
