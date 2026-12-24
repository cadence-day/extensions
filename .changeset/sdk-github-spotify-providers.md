---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/extensions-check": minor
---

`OAUTH_PROVIDERS` lists GitHub (flow `broker`, no scopes, `api.github.com` with `POST` `/graphql` `query-only` and `GET` `/search/commits`) and Spotify (flow `direct`, scope `user-read-recently-played`, `api.spotify.com` with `GET` `/v1/me/player/recently-played`). New optional registry field `OAuthProviderEntry.clientId: "user"`, set for Spotify: each user registers their own app and enters its client id on the phone; there is no client secret, and the extension never sees the id. The checker and `manifest.schema.json` accept `scopes: []` only for a provider whose registry entry has no scopes, and still refuse it for the others. The testing package adds `githubReplies` and `spotifyReplies`: synthetic answers for the fake provider, permission refusals and rate limits included. `SDK_VERSION` stays 1.5.0: no new manifest field, capability or primitive.
