---
"@cadence-day/ext-health": minor
---

New package `@cadence-day/ext-health`, the Health reference extension on SDK
1.1.0: 13 Tier 1 `timesliceMetrics` cards (heart rate, steps, active energy,
sleep, workouts, mindful minutes, walking and running distance, cycling
distance, flights climbed, exercise minutes, stand hours, resting heart rate
and HRV), each with its own toggle in `preferences`, and the `history`
detail sheet (seven days of one metric as `Bars` or a `Sparkline`, a day in
focus with its hours and workouts, `setParams` steps between metrics and
days within the clamp), over `health.hourly` only (`fragment` window,
`lastDays` 7 detail window), with fixtures, English locales and fake-host
tests in three time zones. Versioned on its own, outside the SDK's fixed group.
