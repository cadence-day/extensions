# @cadence-day/ext-strava

## 0.2.0

### Minor Changes

- e3ea59e: **Breaking: how you sign in to Strava.** Each user now signs in with their own Strava app and enters its Client ID and Client Secret on the phone; Cadence's broker is no longer used, and an account connected with 0.1.0 has to be set up again. `OAUTH_PROVIDERS.strava` is flow `direct` with `clientId: "user"`, `clientSecret: "user"` and `pkce: "none"` (Strava has no PKCE), so a manifest for `strava` that says `broker` or `S256` is refused. `@cadence-day/ext-strava` declares both in the Keychain, needs SDK `^1.6.0`, and its README has the setup guide. What it reads from Strava has not changed.

### Patch Changes

- 2229d40: `followUp`, also in SDK contract 1.6.0: an optional function on a widget (`followUp(results, ctx)`) or a detail sheet (`followUp(results, ctx, params)`) that returns a second and last round of `network.fetch` queries built from the first round's answers. The engine calls it at most once, checks the whole list with the new `checkFollowUp`, and then runs `select` once with both rounds. A throw or one bad query skips the follow-up; `select` still runs. The fake host plays it. It also follows the engine's new rule for a 401: after a refresh that worked it is a refused permission (`no-data`, still signed in), and only a refused refresh is `unavailable.reconnect`.
- Updated dependencies [2229d40]
- Updated dependencies [b1c1c6e]
- Updated dependencies [e3ea59e]
  - @cadence-day/extensions-sdk@0.3.0

## 0.1.0

### Minor Changes

- 4d375e4: New extension: Strava (community, by Bruno Adam). A flow widget with the activities that started in the fragment (at most three, then "+N more") and a detail sheet with the seven days ending on the fragment's day, each activity linked with "View on Strava" (`links.open`, `www.strava.com/activities/`). `auth.oauth` (`activity:read`, PKCE, the broker) and one `GET` under `www.strava.com/api/v3/`. No cache: nothing is stored beyond the Keychain token. Requires SDK 1.5.0.

### Patch Changes

- Updated dependencies [c40da94]
- Updated dependencies [66ca140]
  - @cadence-day/extensions-sdk@0.2.0
