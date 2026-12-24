# @cadence-day/ext-spotify

The music you played in a fragment: a sign-in the engine owns (`auth.oauth`),
one request the engine makes (`network.fetch`) and links out (`links.open`),
SDK primitives only. Built against SDK `^1.6.0`.

Developer: Bruno Adam (bruno@cadence.day). Built on the
[Spotify Web API](https://developer.spotify.com/documentation/web-api)
(`reference`). Whether Cadence certifies it is decided in the app, never in
this manifest.

## Set up

You sign in with your own Spotify app. Your iPhone signs in with Spotify
directly (PKCE), and no client secret is ever needed.

1. Sign in at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard).
   The account needs Spotify Premium.
2. Tap **Create app**. Any name and description will do; leave "Spotify" out
   of the name.
3. Under Redirect URIs, enter `cadence://oauth/spotify` and tap **Add**.
4. Under APIs used, choose **Web API**.
5. Read and accept the terms, then save.
6. Open the app's settings and copy the **Client ID**. Cadence never needs the
   Client secret.
7. In Cadence: Settings, Extensions, Spotify, Account. Paste the Client ID and
   tap **Connect**.

The redirect address is:

```
cadence://oauth/spotify
```

The dashboard's button names and requirements are not confirmed against the
live site; they may differ.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Widget (flow, Tier 2) | `tracks` | "7 tracks · about 26 min", then up to two tracks with their artist and "×n" for repeats, then "+N more" plays. A tap on a track opens it in Spotify; a tap on the rest of the card opens the sheet. |
| Detail sheet | `tracks` | Every track played in the fragment, in the order first played: that time, title, artist and repeats, each with "Open in Spotify". |

The count is of plays, repeats included. It says "about" because Spotify gives
each track's length, not how long it was played: a track cut short still counts
in full.

The text "Spotify" is shown with the tracks; the app draws Spotify's mark. The
extension adds no logo and no album art.

| State | What it says |
| --- | --- |
| Not connected, or no Client ID yet | Connect Spotify in Settings, Extensions, with the Client ID of your own Spotify app |
| Nothing played in the fragment | No music in this fragment |
| Fragment older than the last 50 tracks | Spotify only shares your last 50 tracks |
| Fragment partly older than them | The tracks, and a line saying earlier music may be missing |
| Offline, timeout or an unreadable answer | Can't reach Spotify right now |
| Rate limited (429) | Spotify is busy right now. Try again in a few minutes |
| Permission refused (403) | Spotify did not allow this. Check your app in the Spotify developer dashboard |
| Sign-in no longer valid | The app's own reconnect words (`unavailable.reconnect`) |
| Turned off by Cadence | The app's own words (`unavailable.disabled`) |

A 403 whose body is not JSON never reaches the extension, so it reads as
"Can't reach Spotify right now".

## What is assumed about Spotify

None of this is confirmed against Spotify's reference; it comes from search
results and community reports.

- **Only the last 50 tracks exist.** One request asks for `limit=50`, the
  most allowed, with no `before` or `after` cursor. Those cursors are taken to
  filter the same 50 plays, not to reach older ones, so the extension never
  pages.
- **Fewer than 50 returned means nothing older is hidden.** So "No music in
  this fragment" is said only when fewer than 50 came back, or when the oldest
  of them is at or before the fragment's start. If Spotify returns a short list
  while holding older plays, an older fragment would wrongly read as empty.
- **`played_at` is the start of the play.** Sources disagree on whether it is
  the start or the end. A play belongs to the fragment holding that instant
  (at or after its start, before its end). If it is in fact the end, times are
  up to one track late and a track can land in the next fragment. Only
  `playStartMs` in `src/tracks.ts` would change.
- Podcast episodes are not returned, and a skipped track may be missing.

## What it asks for

| Capability | Scope | Why |
| --- | --- | --- |
| `auth.oauth` | `spotify`, `user-read-recently-played`, PKCE `S256`, flow `direct` with your own Client ID | Read the tracks you played recently. No playback, library, playlist or profile access. |
| `network.fetch` | `api.spotify.com`, `GET /v1/me/player/recently-played`, 512 KB, 60 an hour | One request per surface. The engine attaches the token. |
| `links.open` | `open.spotify.com`, `/track/` | "Open in Spotify". Any other URL is ignored. |

| Item | Store | Retention |
| --- | --- | --- |
| `oauth.token` | device Keychain, outside backup | until you disconnect |
| `oauth.client` (Client ID) | device Keychain, outside backup | until you delete it |
| `spotify.tracks` | memory only | not stored |

No listening history is kept, and nothing is computed across fragments.

## Layout

```
manifest.json      the manifest (cadence-ext-check validates it)
locales/en.json    English strings, the same table as manifest.locales.en (read through `t`)
src/index.ts       defineExtension: manifest, widget, detail sheet
src/widget.tsx     the tracks widget
src/detail.tsx     the sheet
src/tracks.ts      pure logic: the request, parsing, the fragment filter, repeats, the 50-track limit
src/i18n.ts        reasons and labels
src/fixtures.ts    synthetic sample data
__tests__/         tests on the fake host and fake provider account (@cadence-day/extensions-testing)
```

## Develop

From the repository root:

```bash
npm ci --ignore-scripts && npm run build
npm test -w extensions/spotify           # runs in UTC, America/New_York and Asia/Kolkata
npm run check:manifest && npm run check:scan
```

Tests never call Spotify: the fake provider answers with synthetic JSON and a
fake token.
