# @cadence-day/ext-linear

## 0.2.0

### Minor Changes

- ebf33e7: New `summary` flow widget: your day in Linear. Points done (sum of the estimates of the issues completed in the span), issues closed and started, and the projects and teams worked on. One query-only `POST api.linear.app/graphql` that adds `estimate`, `project { name }` and `team { name }` and asks for no titles. Nothing is stored. The Cadence app draws it on Log's day-complete footer (cadence-day/cadence-app#3030).

### Patch Changes

- 2229d40: `followUp`, also in SDK contract 1.6.0: an optional function on a widget (`followUp(results, ctx)`) or a detail sheet (`followUp(results, ctx, params)`) that returns a second and last round of `network.fetch` queries built from the first round's answers. The engine calls it at most once, checks the whole list with the new `checkFollowUp`, and then runs `select` once with both rounds. A throw or one bad query skips the follow-up; `select` still runs. The fake host plays it. It also follows the engine's new rule for a 401: after a refresh that worked it is a refused permission (`no-data`, still signed in), and only a refused refresh is `unavailable.reconnect`.
- Updated dependencies [2229d40]
- Updated dependencies [b1c1c6e]
- Updated dependencies [e3ea59e]
  - @cadence-day/extensions-sdk@0.3.0

## 0.1.0

### Minor Changes

- 848d888: New extension: Linear (community, by Bruno Adam). A flow widget with the Linear issues assigned to you that were started or completed in the fragment, in two groups (Started, Completed; at most five each, then "+N more"). Each row shows only the issue's title and identifier, and a tap opens the issue on linear.app (`links.open`, `linear.app`, `openLink`). One GraphQL query, `POST api.linear.app/graphql`, `query-only`, asking for `identifier`, `title`, `url`, `startedAt` and `completedAt` only. `auth.oauth` (`read`, PKCE, the broker). Nothing is stored beyond the Keychain token. Behind the `extensions` flag. Requires SDK 1.5.0.

### Patch Changes

- Updated dependencies [c40da94]
- Updated dependencies [66ca140]
  - @cadence-day/extensions-sdk@0.2.0
