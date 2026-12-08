---
"@cadence-day/ext-calendar": minor
---

New package `@cadence-day/ext-calendar`, the Calendar reference extension on
SDK 1.1.0: the `calendar` flow widget (timed events overlapping the hour, at
most three, then "+N more", with calendar colour swatches; a tap opens the
agenda) and the `agenda` detail sheet (the day's timed events, with Previous
and Next day buttons stepping `{ dayOffset }` within the seven days ending on
the hour's day), over `calendar.events` only (`fragment` window, `day`
detail window), with fixtures, English locales and fake-host tests.
Versioned on its own, outside the SDK's fixed group.
