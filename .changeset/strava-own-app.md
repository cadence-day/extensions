---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/extensions-check": minor
"@cadence-day/ext-strava": minor
---

**Breaking: how you sign in to Strava.** Each user now signs in with their own Strava app and enters its Client ID and Client Secret on the phone; Cadence's broker is no longer used, and an account connected with 0.1.0 has to be set up again. `OAUTH_PROVIDERS.strava` is flow `direct` with `clientId: "user"`, `clientSecret: "user"` and `pkce: "none"` (Strava has no PKCE), so a manifest for `strava` that says `broker` or `S256` is refused. `@cadence-day/ext-strava` declares both in the Keychain, needs SDK `^1.6.0`, and its README has the setup guide. What it reads from Strava has not changed.
