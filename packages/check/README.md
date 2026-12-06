# @cadence-day/extensions-check

The manifest validator (`validateManifest`), the source scan (`scanSources`),
`checkPackageJson` and `checkPackage`: the "never" list of the extensions PRD
as code. One file of erasable TypeScript, loaded by Node's type stripping, so
no build step is needed. Every rule has a failing case in `__tests__/`.

Extracted unchanged from the app's incubation copy. Entry points: `.`
(`src/index.ts`) and the `cadence-ext-check` bin (`bin/check.mjs`).
`npm run ext:manifest` and `npm run ext:scan` run it over every
`extensions/*` (CI).
