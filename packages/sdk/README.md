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
against (`1.2.0`); the npm version is separate and stays `0.x`.
`CONTRACT_VERSION` (the manifest format) stays `1`: 1.2.0 only adds.

## What 1.1.0 adds (additive over 1.0.0)

| Area | Types | Rule (shared by the engine and the fake host) |
| --- | --- | --- |
| Presses | `PressAction`, `ButtonProps`, `Card.onPress` | `checkPress`, `resolvePress` |
| Per-surface windows | `CapabilityScope[...].detailWindow`, `Surface` | `windowFor`, `windowWidth` |
| Which day | `WindowParams.dayOffset` (and `days`) | `clampDayOffset`, `clampWindow`, `startOfLocalDay`, `CAPABILITY_MAX_DAYS` |
| Swatch | `SdkUi.Swatch`, `Row.swatch`, `SwatchValue` | `normalizeSwatchColor` |
| Strings | `SdkTranslate`, `t` on widget and detail props, extra `locales` | `createTranslator`, `interpolate` |

`IssueCode` gains `press-invalid`, recorded by the engine, never by an
extension.

## What 1.2.0 adds (additive over 1.1.0)

Provider extensions (PRD §11.1): the user's own account at a provider Cadence
registered, read through requests the engine makes.

| Area | Types | Rule (shared by the engine and the fake host) |
| --- | --- | --- |
| Capabilities | `CapabilityId` gains `auth.oauth` (`OAuthScope`) and `network.fetch` (`FetchScope`, `FetchHostGrant`) | `packages/check` rules 1 to 6 |
| Registry | `OAuthProviderEntry`, `OAuthProviderRegistry` | `OAUTH_PROVIDERS` (public part; Strava) |
| Queries | `CapabilityQuery.key`, `FetchParams` | `checkFetchRequest`, `isFetchKey`, `FETCH_KEY`, `isGraphqlQueryOnly`, `hostProblem`, `isCleanPath`, `pathWithin` |
| Results | `CapabilityResults["network.fetch"][key]` is a `FetchResponse` (`{ status, json }`) | `acceptFetchResponse`, `FETCH_LIMITS` |
| Reasons | `EmptyReason`, with `unavailable.reconnect` and `unavailable.disabled` | |
| Data | `CollectedItem.encrypted` gains `"keychain"` | |

The token never reaches an extension: not in props, results, state or
`reportIssue`. Extension code still may not contain `fetch`. The doc comments in `src/types.ts` and `src/rules.ts` are the
contract.

Entry points: `.`, `./types`, `./manifest.schema.json` (all under `dist/`).
