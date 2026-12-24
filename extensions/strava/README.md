# @cadence-day/ext-strava

Your Strava activities next to the fragments you log: the activities that
started in a fragment, and the seven days ending on its day. The first
community extension, and the reference for a provider extension: a sign-in
the engine owns (`auth.oauth`), requests the engine makes (`network.fetch`)
and links out (`links.open`), SDK primitives only. Built against SDK `^1.6.0`.

Developer: Bruno Adam (bruno@cadence.day). Built on the
[Strava API](https://developers.strava.com) (`reference`). Whether Cadence
certifies it is decided in the app, never in this manifest.

## Set up

You sign in with your own Strava app. Cadence has none, and its servers take
no part in the sign-in.

1. Open [strava.com/settings/api](https://www.strava.com/settings/api).
   Creating an app needs an active Strava subscription.
2. Create an app. Any name and category will do.
3. Set **Authorization Callback Domain** to `oauth`.
4. Copy the **Client ID** and the **Client Secret**.
5. In Cadence, open Settings, Extensions, Strava, Account. Paste both and tap
   **Connect**.

Both stay in this iPhone's Keychain, outside backups, and are sent only to
Strava. The extension's code never sees them. Never paste the secret into an
issue or a screenshot; if it gets out, replace it at Strava.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Widget (flow, Tier 2) | `activities` | The activities that started in the fragment (half-open: at or after its start, before its end), in start order: name, sport, moving time and distance (`format.distance`, in the user's units). At most three, then "+N more". A tap opens the sheet. |
| Detail sheet | `activities` | The seven local days ending on the fragment's day, oldest first, each with its count, moving time and distance; the open day is in the accent colour and its activities are listed with their start time, each with "View on Strava". "Previous day" and "Next day" step within the seven days (`setParams { dayOffset }`, clamped, disabled at either end). "Powered by Strava" closes the sheet. |

States, all quiet: not set up or not connected is a line pointing to Settings,
never a sign-in prompt (`ext.strava.empty.notConnected`); a refused refresh or a
second 401 is the engine's `unavailable.reconnect`; the kill switch is
`unavailable.disabled`; a 429 says Strava is busy
(`ext.strava.empty.rateLimited`); offline or a timeout is the engine's
`no-data`; nothing in the fragment is `ext.strava.empty.none`.

Sample mode (gallery and edit mode previews) draws invented activities from
`src/fixtures.ts`; a press does nothing there.

## What it asks for

| Capability | Scope | Why |
| --- | --- | --- |
| `auth.oauth` | `strava`, `activity:read`, flow `direct` with your own Strava app, `pkce: "none"` (Strava has no PKCE and asks for the client secret instead) | Read your activities. Never `activity:read_all` (private activities), never a write scope. The token stays in the Keychain; the extension never sees it. |
| `network.fetch` | `www.strava.com`, `/api/v3/`, `GET`, 256 KB, 30 an hour | One `GET /api/v3/athlete/activities` per surface, bounded by `after`, `before` and `per_page`. The engine attaches the token, refreshes once on a 401 and retries once. |
| `links.open` | `www.strava.com`, `/activities/` | "View on Strava" opens `https://www.strava.com/activities/<id>` in the in-app browser. Any other URL is ignored. |

It declares no `storage.kv` and no `timeslice.context`: the widget's context
already carries the fragment, and see "Caching" below.

| Item | Store | Retention |
| --- | --- | --- |
| `oauth.token` | device Keychain, outside backup | until you disconnect |
| `oauth.client` (Client ID, Client Secret) | device Keychain, outside backup | until you delete it |
| `strava.activities` | memory only | not stored |

## Strava's terms

- **Caching.** Strava's API Policy (effective June 1, 2026), section 6.2:
  "You may not retain Strava Data in your cache for longer than seven (7)
  days." Section 6.3: deletions "must be reflected ... in all cases within
  forty-eight (48) hours." The SDK gives an extension no way to write
  `storage.kv`, so this version keeps nothing: every surface reads live, and
  the engine's `perHour` budget bounds the calls. A cache the engine writes,
  with a TTL under both limits, is tracked in cadence-day/cadence-app#2470.
- **Display.** API Policy 2.3: Strava Data is shown only to the user who
  connected it. This extension shows it on that user's own device only.
- **Brand.** Strava Brand Guidelines (revised September 29, 2025), section 3:
  a link back to Strava data uses the text "View on Strava"; section 4:
  interoperability is stated as "Powered by Strava". Both are plain text here.
  No Strava logo is used, and the icon is a generic bicycle. The engine draws
  an `openLink` button so it reads as a link (bold, underlined, or Strava
  orange `#FC5200`).

## Layout

```
manifest.json      the manifest (cadence-ext-check validates it)
locales/en.json    English strings, the same table as manifest.locales.en (read through `t`)
src/index.ts       defineExtension: manifest, widget, detail sheet
src/widget.tsx     the activities widget
src/detail.tsx     the seven-day sheet
src/activities.ts  pure logic: the request, parsing, the fragment filter, the week and stepping
src/i18n.ts        reasons, sport labels and distances
src/fixtures.ts    synthetic sample data
__tests__/         tests on the fake host and fake provider account (@cadence-day/extensions-testing)
```

## Develop

From the repository root:

```bash
npm ci --ignore-scripts && npm run build
npm test -w extensions/strava            # runs in UTC, America/New_York and Asia/Kolkata
npm run check:manifest && npm run check:scan
```

Tests never call Strava: the fake provider answers with
synthetic JSON and a fake token.
