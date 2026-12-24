---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/ext-linear": patch
"@cadence-day/ext-strava": patch
---

`followUp`, also in SDK contract 1.6.0: an optional function on a widget (`followUp(results, ctx)`) or a detail sheet (`followUp(results, ctx, params)`) that returns a second and last round of `network.fetch` queries built from the first round's answers. The engine calls it at most once, checks the whole list with the new `checkFollowUp`, and then runs `select` once with both rounds. A throw or one bad query skips the follow-up; `select` still runs. The fake host plays it. It also follows the engine's new rule for a 401: after a refresh that worked it is a refused permission (`no-data`, still signed in), and only a refused refresh is `unavailable.reconnect`.
