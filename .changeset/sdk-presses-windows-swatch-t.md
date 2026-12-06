---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/extensions-check": minor
---

SDK contract 1.1.0, additive: declarative presses (`onPress: { action: "openDetail" | "setParams", params }` on `Button` and `Card`), a per-surface `detailWindow` and the `dayOffset` param for `day` windows, a data-fed `Swatch` (and `Row.swatch`), `t(key, vars)` from the manifest's `locales` with extra locale tables, and the rules as pure functions (`clampWindow`, `clampDayOffset`, `resolvePress`, `normalizeSwatchColor`, `createTranslator`). The fake host gains engine projection from `sources`, a detail-sheet harness (`openDetail`, `setParams`, presses) and `t`; it no longer calls `select` when nothing a query asked for came back, as the engine does. The checker validates `detailWindow` and extra locales, and exports `capabilityWidenings` for the app's capability diff.
