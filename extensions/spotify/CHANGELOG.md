# @cadence-day/ext-spotify

## 0.1.0

### Minor Changes

- 128aad5: New extension: Spotify (community, by Bruno Adam). The tracks played in a fragment: a flow widget with the count, the total track length, two tracks and "+N more", and a detail sheet with every track, each with "Open in Spotify". `auth.oauth` (`user-read-recently-played`, PKCE, direct, your own Spotify app's Client ID), one `GET api.spotify.com/v1/me/player/recently-played` and `links.open` for `open.spotify.com/track/`. Spotify shares only your latest tracks: a fragment older than those returned says so rather than "no music". Nothing is stored beyond the Keychain token and Client ID. Requires SDK 1.6.0.

### Patch Changes

- Updated dependencies [2229d40]
- Updated dependencies [b1c1c6e]
- Updated dependencies [e3ea59e]
  - @cadence-day/extensions-sdk@0.3.0
