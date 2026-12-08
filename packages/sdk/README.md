# @cadence-day/extensions-sdk

The Cadence extensions SDK: the contract types (`ExtensionManifest`,
`SdkUi`, the capability catalogue, widget and detail-sheet shapes),
`defineExtension`, `CONTRACT_VERSION` and `SDK_VERSION`, plus the manifest
JSON Schema (`manifest.schema.json`).

Extracted from the app's incubation copy (`extensions/_sdk/` in
cadence-day/cadence-app). Types, `defineExtension`, and the contract's rules
as pure functions: no app import, no native import, no I/O, no clock.
Published to npm as built JavaScript and `.d.ts` (`dist/`), `0.x`, with provenance.

`SDK_VERSION` is the contract version that `engine.sdk` ranges are checked
against (`1.1.0`); the npm version is separate and stays `0.x`.

## What 1.1.0 adds (additive over 1.0.0)

| Area | Types | Rule (shared by the engine and the fake host) |
| --- | --- | --- |
| Presses | `PressAction`, `ButtonProps`, `Card.onPress` | `checkPress`, `resolvePress` |
| Per-surface windows | `CapabilityScope[...].detailWindow`, `Surface` | `windowFor`, `windowWidth` |
| Which day | `WindowParams.dayOffset` (and `days`) | `clampDayOffset`, `clampWindow`, `startOfLocalDay`, `CAPABILITY_MAX_DAYS` |
| Swatch | `SdkUi.Swatch`, `Row.swatch`, `SwatchValue` | `normalizeSwatchColor` |
| Strings | `SdkTranslate`, `t` on widget and detail props, extra `locales` | `createTranslator`, `interpolate` |

`IssueCode` gains `press-invalid`, recorded by the engine, never by an
extension. The doc comments in `src/types.ts` and `src/rules.ts` are the
contract.

Entry points: `.`, `./types`, `./manifest.schema.json` (all under `dist/`).
