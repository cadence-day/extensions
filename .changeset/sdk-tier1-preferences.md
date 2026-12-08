---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/extensions-check": minor
---

SDK contract 1.3.0, additive: Tier 1 cards and preferences. `timesliceMetrics` is typed (`TimesliceMetricDefinition`) and checked: kind, aggregate and renderer legality (`METRIC_LEGALITY`), `source.metric` inside the declared `health.hourly` scope, label length, the unit list, unique keys. A card can open the detail sheet (`detail: { params }`, `metricPress`), set its rounding (`precision`, `roundMetric`) and use a locale-dependent unit (`{ metric: "km", imperial: "mi" }`, `pickUnit`). A preference declares what it switches off (`gates`: a metric, a widget or a card; `effectivePreferences`, `preferenceGates`, `gateScope`), and components receive a read-only `preferences` prop. On the detail surface `lastDays` now ends on the detail day instead of today (still cut at now; unchanged when opened from today). The checker refuses unknown manifest keys, as the JSON Schema does, repeated preference keys, `dependsOn` loops, and 1.3.0 fields on an engine range below 1.3.0. The fake host applies the gates, presses and formats Tier 1 cards (`metricCards`, `pressMetric`, `formatMetric`, `setPreference`) and anchors `lastDays` like the engine.
