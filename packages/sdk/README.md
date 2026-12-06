# @cadence-day/extensions-sdk

The Cadence extensions SDK: the contract types (`ExtensionManifest`,
`SdkUi`, the capability catalogue, widget and detail-sheet shapes),
`defineExtension`, `CONTRACT_VERSION` and `SDK_VERSION`, plus the manifest
JSON Schema (`manifest.schema.json`).

Extracted unchanged from the app's incubation copy (`extensions/_sdk/` in
cadence-day/cadence-app). Type-only apart from `defineExtension`: no app
import, no native import. Published to npm as built JavaScript and `.d.ts` (`dist/`), `0.x`, with provenance.

Entry points: `.`, `./types`, `./manifest.schema.json` (all under `dist/`).
