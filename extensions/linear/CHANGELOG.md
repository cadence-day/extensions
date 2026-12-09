# @cadence-day/ext-linear

## 0.1.0

### Minor Changes

- 848d888: New extension: Linear (community, by Bruno Adam). A flow widget with the Linear issues assigned to you that were started or completed in the fragment, in two groups (Started, Completed; at most five each, then "+N more"). Each row shows only the issue's title and identifier, and a tap opens the issue on linear.app (`links.open`, `linear.app`, `openLink`). One GraphQL query, `POST api.linear.app/graphql`, `query-only`, asking for `identifier`, `title`, `url`, `startedAt` and `completedAt` only. `auth.oauth` (`read`, PKCE, the broker). Nothing is stored beyond the Keychain token. Behind the `extensions` flag. Requires SDK 1.5.0.

### Patch Changes

- Updated dependencies [c40da94]
- Updated dependencies [66ca140]
  - @cadence-day/extensions-sdk@0.2.0
