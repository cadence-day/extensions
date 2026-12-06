# @cadence-day/ext-calendar

The Calendar reference extension for Cadence: the events from your phone's
calendar next to the hour you logged, and that day's agenda. It is also the
template for writing an extension: one capability, one Tier 2 widget, one
detail sheet, SDK primitives only.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Widget (flow, Tier 2) | `calendar` | The timed events that overlap the hour, in start order, at most three, then "+N more". All-day events never appear. Nothing at all when the hour has no event. |
| Detail sheet | `agenda` | The timed events of the hour's day, the hour's own marked "This hour". Params `{ dayOffset }` step the day; the clamp is the seven days ending on the hour's day, never later. |

Sample mode (gallery and edit mode previews) draws invented events from
`src/fixtures.ts`; nothing there comes from a real calendar.

## What it asks for

```json
{ "id": "calendar.events", "scope": { "fields": ["time", "title", "calendarColor"], "window": { "kind": "day" } } }
```

One request, behind the app's `deviceCalendar` flag, iOS only. The widget
reads the day and keeps only what overlaps the hour; the detail sheet reads the
same day. Events are read live by the app and never stored: the extension has
no `storage.kv`, no network and no native access. Titles are display only.

## Layout

```
manifest.json      the manifest (cadence-ext-check validates it)
locales/en.json    English strings, the same table as manifest.locales.en
src/index.ts       defineExtension: manifest, widget, detail sheet
src/widget.tsx     the calendar widget
src/detail.tsx     the agenda detail sheet
src/events.ts      pure logic: overlap, cap, day clamp, stepping
src/fixtures.ts    synthetic sample data
__tests__/         tests on the fake host (@cadence-day/extensions-testing)
```

## Develop

From the repository root:

```bash
npm ci --ignore-scripts && npm run build
npm test -w extensions/calendar
npm run check:manifest && npm run check:scan
```

## Versioning

This package versions on its own, outside the SDK's fixed group, starting at
`0.x`. The app pins the manifest's `version` in `approved-extensions.json`, so
a calendar change never bumps the SDK and an SDK feature never bumps the
calendar's minor; an SDK release only republishes it as a patch with the new
SDK version pinned (Changesets' internal dependency update). `manifest.json`
follows `package.json`, copied by the Version packages PR. Every change carries
a changeset (`npm run changeset`).

## Licence

Apache-2.0, see [LICENSE](LICENSE).
