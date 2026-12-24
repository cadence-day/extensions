---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/extensions-check": minor
---

SDK contract 1.6.0, additive over 1.5.0 (`contractVersion` stays 1). `OAUTH_PROVIDERS` lists GitHub (flow `broker`, no scopes, one `query-only` `POST` to `api.github.com/graphql`) and Spotify (flow `direct`, scope `user-read-recently-played`, `GET` `api.spotify.com/v1/me/player/recently-played`, the user's own client id). New optional registry fields: `clientId: "user"` and `clientSecret: "user"` (each user registers their own app at the provider and enters these on the phone; the engine keeps them in the Keychain and the extension never sees them) and `pkce: "none"` (the provider has no PKCE, and the manifest says so). `packages/check` and `manifest.schema.json`: `scopes: []` only for a provider whose registry entry has none; `pkce` must match the registry (`oauth-pkce-mismatch`); the user's client id and secret must be a declared Keychain data item (`oauth-client-undeclared`); these providers need `engine.sdk` `^1.6.0`; dropping PKCE is a widening. The testing package adds `githubReplies` and `spotifyReplies`: synthetic answers for the fake provider, permission refusals and rate limits included.
