---
"@cadence-day/ext-strava": minor
---

New extension: Strava (community, by Bruno Adam). A flow widget with the activities that started in the fragment (at most three, then "+N more") and a detail sheet with the seven days ending on the fragment's day, each activity linked with "View on Strava" (`links.open`, `www.strava.com/activities/`). `auth.oauth` (`activity:read`, PKCE, the broker) and one `GET` under `www.strava.com/api/v3/`. No cache: nothing is stored beyond the Keychain token. Requires SDK 1.5.0.
