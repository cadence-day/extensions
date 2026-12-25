# @cadence-day/ext-health

## 0.1.3

### Patch Changes

- cff2352: Reworded why Health is read: the hour you open and nearby hours, and 7 days of one metric. No change to what is asked for.

## 0.1.2

### Patch Changes

- Updated dependencies [2229d40]
- Updated dependencies [b1c1c6e]
- Updated dependencies [e3ea59e]
  - @cadence-day/extensions-sdk@0.3.0

## 0.1.1

### Patch Changes

- Updated dependencies [c40da94]
- Updated dependencies [66ca140]
  - @cadence-day/extensions-sdk@0.2.0

## 0.1.0

### Minor Changes

- 751454e: New package `@cadence-day/ext-health`, the Health reference extension on SDK
  1.3.0: 13 Tier 1 `timesliceMetrics` cards (heart rate, steps, active energy,
  sleep, workouts, mindful minutes, walking and running distance, cycling
  distance, flights climbed, exercise minutes, stand hours, resting heart rate
  and HRV), each with its unit, opening the detail sheet on its metric
  (`detail`), and gated by its own toggle (`preferences[].gates`); the distance
  cards use `{ metric: "km", imperial: "mi" }` and one decimal (two below one).
  The `history` detail sheet shows the seven days ending on the fragment's day
  as `Bars` or a `Sparkline`, a day in focus with its hours and workouts, and
  `setParams` steps between metrics and days within the clamp. Over
  `health.hourly` only (`fragment` window, `lastDays` 7 detail window), with
  fixtures, English locales and fake-host tests in three time zones. Versioned
  on its own, outside the SDK's fixed group.

### Patch Changes

- Updated dependencies [6844112]
- Updated dependencies [c605471]
- Updated dependencies [f9bc7e2]
- Updated dependencies [3e7d55d]
- Updated dependencies [93ca78a]
  - @cadence-day/extensions-sdk@0.1.0
