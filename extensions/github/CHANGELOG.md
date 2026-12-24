# @cadence-day/ext-github

## 0.1.0

### Minor Changes

- 6431b1a: New extension: GitHub (community, by Bruno Adam). Your commits and the pull requests you opened, merged or reviewed in a fragment, by organization and repository: a flow widget whose pull requests open on GitHub, and a detail sheet. Counts every commit once, by author date, on every branch Cadence can see, and says "At least" only when a limit was hit. A switch hides private names. `auth.oauth` (GitHub App, no scopes), query-only `POST api.github.com/graphql` and `links.open` for `github.com`; no query asks for code. Nothing is stored beyond the Keychain token. Requires SDK 1.6.0.

### Patch Changes

- Updated dependencies [2229d40]
- Updated dependencies [b1c1c6e]
- Updated dependencies [e3ea59e]
  - @cadence-day/extensions-sdk@0.3.0
