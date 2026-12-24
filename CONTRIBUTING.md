# Contributing

Thanks for building on Cadence. This file is short on purpose; the authoring
guide will live in the Cadence docs once it is published.

## Licence and sign-off (DCO)

Everything here is Apache-2.0. There is no CLA. Instead, every commit must
carry a `Signed-off-by` line, which certifies the
[Developer Certificate of Origin 1.1](https://developercertificate.org/): you
wrote the change or have the right to submit it under Apache-2.0.

```bash
git commit -s -m "Add the day-peek widget"      # adds: Signed-off-by: Your Name <you@example.com>
git rebase --signoff origin/main                # fix a branch that is missing it
```

The name and email must be yours and match the commit's author or committer.
CI fails a pull request with any unsigned commit. Do not copy in code under a
licence that is not compatible with Apache-2.0, and name every new dependency
and its licence in the PR.

## What an extension may and may not do

An extension is bundled into the app and runs in its JavaScript context, so the
rules are strict and enforced by `packages/check` and in review:

- Import only `react`, `@cadence-day/extensions-sdk` and relative files inside
  your package. No runtime dependency beyond the SDK and React peers.
- No `require`, dynamic `import()`, `eval`, `Function`, `globalThis`, `window`,
  `global`, `process`, `fetch`, `XMLHttpRequest` or `WebSocket`.
- Declare every capability, metric and window in `manifest.json`, with a
  reason. Ask for the least you need.
- No secrets, writes or native access. These are not capabilities in v1, and
  requests to add them are declined. The one way to the network is a provider
  extension (SDK 1.2.0, below): the engine makes the request, never your code.
- No secret and no real personal data in the repo. Fixtures are synthetic.

A new capability, SDK primitive or manifest field needs an engine change in the
closed app, so it cannot be added by a pull request alone. Open an issue
describing the use case first; a maintainer decides.

### Interaction, windows, colour and strings (SDK 1.1.0)

These need `"engine": { "sdk": "^1.1.0" }` in `manifest.json`; an app on an
older SDK refuses the extension rather than crashing on it.

- **Presses are data, not functions.** `Button` and `Card` take
  `onPress={{ action: "openDetail", params }}` (a widget whose manifest entry
  has `hasDetail: true`) or `onPress={{ action: "setParams", params }}` (the
  detail sheet). The engine checks and copies the press and runs its own
  `openDetail` or `setParams`; none of your code runs on a tap. `params` is
  plain JSON (no functions, dates or `undefined`), at most 4 levels deep and
  1024 characters. A press in the wrong place, or malformed, does nothing.
  With `hasDetail: true`, a tap on the card's own chrome opens the detail
  sheet with no params.
- **Two windows per capability.** `window` is what widgets see;
  `detailWindow` (optional) is what the detail sheet sees, and must be at
  least as wide (`fragment` < `day` < `lastDays`). For example the Calendar
  asks for `fragment` plus a `day` detail window.
- **Which day.** A `day` detail window reads `params.dayOffset` from the
  query: whole days relative to the fragment's day, clamped by the engine to
  the 7 days ending on it (`clampDayOffset`), never later. Use the SDK's
  `clampDayOffset` and `startOfLocalDay` in `select` so your sheet agrees with
  the engine.
- **Colour from data.** `ui.Swatch color={row.calendarColor}` or
  `ui.Row swatch={...}` draws a small dot. Only a colour token or a `#rgb` /
  `#rrggbb` / `#rrggbbaa` value is drawn; anything else is grey. Text and
  layout colours stay tokens.
- **Strings.** Components receive `t(key, vars)`, resolved from your
  manifest's `locales` (the user's locale, then its language, then `en`).
  Extra tables such as `"fr"` may hold only keys that `en` has.

Test all of it with `createFakeHost(ext, { sources, now })`: `renderWidget`,
`pressWidget`, `openDetail` and the returned sheet's `press`, `setParams`
and `element()` run the same rules as the app.

### Provider extensions: `auth.oauth` and `network.fetch` (SDK 1.2.0)

A provider extension reads the user's own account at a provider such as
Strava. It needs `"engine": { "sdk": "^1.2.0" }` or later. The rules, all checked by
`packages/check`:

- **Name a provider, never add one.** `auth.oauth`'s scope is `{ provider,
  scopes, pkce, flow }`. The provider, its read-only scopes, its flow and its
  `pkce` (`"S256"`, or `"none"` where the provider has no PKCE) must match `OAUTH_PROVIDERS` in the SDK (today: `strava`, scope
  `activity:read`, flow `direct`, `pkce: "none"`, with the client id and
  secret of the user's own Strava app; `linear`, scope `read`, flow `broker`,
  `api.linear.app/graphql` `POST` `query-only`; `github`, no scopes, flow
  `broker`, `api.github.com/graphql` `POST` `query-only`; `spotify`, scope
  `user-read-recently-played`, flow `direct`,
  `api.spotify.com/v1/me/player/recently-played` `GET`, with the client id of
  the user's own Spotify app, `clientId: "user"`). `scopes` is `[]` only
  for a provider listed without scopes (`github`: what Cadence may read is set
  in its registration there). Its `reason` is shown before "Connect". It is
  never `optional`, and an extension has at most one.
- **Declare every request.** `network.fetch`'s scope is `{ hosts: [{ host,
  pathPrefix, methods, graphql? }], maxResponseKb, perHour }`. Each host is an
  exact lower-case HTTPS host name (no scheme, port, IP address or wildcard),
  each prefix and method must be inside the provider's registry entry, and a
  registry host marked `graphql: "query-only"` stays so. `maxResponseKb` is
  1..512, `perHour` 1..120. `network.fetch` needs `auth.oauth`.
- **No sensor data beside it.** `network.fetch` may not be combined with
  `health.hourly`, `location.segments` or `calendar.events`.
  `timeslice.context` and `storage.kv` are fine.
- **iOS only.** `platforms` is exactly `["ios"]` (the token lives in the
  Keychain).
- **Declare the token.** One `data` item with `store: "device-keychain"`,
  `encrypted: "keychain"`, `sync: "device-only"`, `backup: "excluded"`,
  `retention: { kind: "until-deleted" }`, `deletable: true`, `exportable:
  false`, `appPrivacy: []`.
- **The user's own client (SDK 1.6.0).** Where the registry says `clientId:
  "user"` (`spotify`, `strava`), each user registers an app at the provider and
  enters its client id on the phone; with `clientSecret: "user"` (`strava`),
  its secret too. The
  engine keeps both and your code never sees them, so declare them like the
  token: a data item with the same values whose `fields` name `client_id` (and
  `client_secret`). These providers, and `github`, need `"^1.6.0"`.
- **Two rounds of requests at most.** `request` gets the fragment, never an
  answer. When a request depends on one (the account's id, then what that
  account did), return it from the optional `followUp(results, ctx)` on the
  widget or `followUp(results, ctx, params)` on the sheet (SDK 1.6.0). It is
  pure, runs at most once, may only ask `network.fetch`, with keys the first
  round did not use, and spends the same `perHour`. A throw or one bad query
  skips the whole follow-up; `select` still runs, once, with every answer that
  came back. A missing key means "not read": say "At least" or "can't read".
- **Still no `fetch`.** Your code asks with a query, `{ capability:
  "network.fetch", key, params: { host, path, method, query?, body? } }`; the
  engine checks it (`checkFetchRequest`), attaches the token and returns
  `results["network.fetch"][key]` as `{ status, json }`, never headers. You
  never see the token. When the account is not connected the widget gets
  `unavailable.permission` (a client id the user has not entered yet
  included); after a refused refresh, `unavailable.reconnect` (a 401 after a
  refresh that worked is a refused permission: `no-data`, still signed in);
  when Cadence turns the extension off, `unavailable.disabled`.
- **A refused permission is an answer, not a lost sign-in.** A 403 with a JSON
  body, or a GraphQL 200 with `errors`, reaches your `select`. Give it its own
  words (`{ status: "empty", reason: "ext.<id>.<key>" }`), and never draw it, a
  failed request (`no-data`) or a missing key as "nothing here".

Test it with `createFakeHost(ext, { provider: { respond, connection, refresh } })`:
`host.provider.requests` shows what the engine sent (with the fake token),
and `connect()` / `disconnect()` move between states. `githubReplies` and
`spotifyReplies` build those providers' answers, refusals and rate limits
included.

**A new provider, scope or host** needs Cadence to register an OAuth app at the
provider and to add it to the broker and the engine. Open an issue naming the
provider and the read-only scopes; a pull request that edits `OAUTH_PROVIDERS`
alone is declined.

### Tier 1 cards and preferences (SDK 1.3.0)

These need `"engine": { "sdk": "^1.3.0" }` when you use `detail`,
`precision`, a locale-dependent unit or `gates` (the checker says
`engine-too-old` otherwise).

- **A card is data.** A `timesliceMetrics` entry is a card the app draws,
  with no component. `packages/check` checks every field:
  - `key` is unique among cards and widgets (both become `ext.<id>.<key>`);
  - `label` is at most 24 characters;
  - `kind` decides `aggregate` and `renderer`:

    | kind | aggregate | renderer |
    | --- | --- | --- |
    | `count`, `quantity`, `duration` | `sum`, `count` | `stat` |
    | `level` | `latest`, `mean` | `stat` |
    | `range` | `min`, `mean`, `max` | `stat-range` |

  - `source` is `{ "type": "capability", "id": "health.hourly", "metric" }`,
    and the metric must be in your declared `metrics`;
  - `unit` is one of `steps`, `bpm`, `kcal`, `min`, `h`, `ms`, `km`, `mi`, `m`,
    `ft`, `floors`, `%`, or none.
- **A card can open your detail sheet.** `"detail": { "params": { "metric":
  "steps" } }` opens `detailSheet` with those params on a tap, exactly like
  `{ action: "openDetail", params }` from a widget. Params follow the press
  rules. Without `detail`, a tap does nothing.
- **Numbers.** `"precision": { "decimals": 1, "decimalsBelowOne": 2,
  "rounding": "half-up" }` sets how a card writes its number (`2.0 km`,
  `0.04 km`). Without it, a card shows whole numbers (`72`, never `72.4`).
  Rounding is `half-up`, `half-even`, `floor`, `ceil` or `trunc`.
- **Units by region.** `"unit": { "metric": "km", "imperial": "mi" }` (or
  `m`/`ft`) draws miles where the device's measurement system is US or UK,
  the same switch the engine uses to convert distance rows.
- **Preferences say what they switch off.** `"gates": [{ "metric": "steps" }]`
  leaves the metric out of every `health.hourly` query while the preference is
  off, and hides the cards that read it; `{ "widget": "<key>" }` and
  `{ "card": "<key>" }` hide one widget or card. A target must be declared.
  A preference with `dependsOn` counts as off while its parent is off.
- **Components can read preferences, never write them.** Widget and detail
  props carry `preferences` (every declared key, its effective value). Read
  it as `preferences?.key`: the type keeps it optional for older hosts.
- **`lastDays` on the sheet ends on the sheet's day.** A `lastDays`
  `detailWindow` covers the days up to the day the sheet was opened from,
  still never past now. Count your days from `DetailContext.windowStartMs`.

Test it with `createFakeHost(ext, { preferences, measurementSystem })`:
`metricCards()`, `pressMetric(key, ctx)`, `formatMetric(key, value)` and
`setPreference(key, value)` apply the same rules as the app.

## Pull requests

1. Fork, branch from `main`, keep the change small (one extension or one topic).
2. Run `npm ci --ignore-scripts && npm run build`, then
   `npm run lint && npm run typecheck && npm test && npm run check:manifest && npm run check:scan`.
3. **Add a changeset** with `npm run changeset`: pick the packages you
   changed, pick `patch` or `minor` (the SDK stays `0.x`, so a breaking change
   is a `minor`; `major` is refused), and write one line for the changelog.
   Commit the `.changeset/*.md` file. A PR that changes package or extension
   source without one fails CI. A docs-only or CI-only PR takes the
   `no-changeset` label, which a maintainer adds.
4. Open the PR and fill in the template. CI runs lint, tsc, the manifest
   validator, the source scan, tests on the fake host, a secret scan and the
   DCO check. CI never receives a secret and never runs on a fork with
   elevated rights.
5. A human maintainer (the CODEOWNERS team) reviews every PR. Automated
   tooling may post check results as comments; only a maintainer approves or
   merges.

## How a release happens

Releases are automatic and need no one to run a command. The three packages
(`@cadence-day/extensions-sdk`, `-testing`, `-check`) share one version and
stay on `0.x`. Each extension (`@cadence-day/ext-<id>`) has its own version,
outside that group, and its `manifest.json` version follows its
`package.json` (the Version packages PR copies it; the release guard checks it).

1. Merged PRs leave their changesets on `main`. The release workflow opens or
   updates one pull request, **Version packages**, that bumps the versions and
   writes the changelogs.
2. The owner reviews and merges that PR. Only the owner merges into `main`.
3. The same workflow then builds, publishes the three packages (and any
   extension with a new version) to npm with provenance (`--provenance
   --access public`, in the order sdk, testing, check), tags the release, and creates the GitHub releases. It then tells
   `cadence-day/cadence-app` that a release is out, when that repository's
   dispatch token is configured.

Agents and contributors never run `npm publish`. To rehearse a release, run
the **Release** workflow by hand: it only builds and runs `npm publish
--dry-run`.

## Reporting a vulnerability

Do not open a public issue for a security problem or for something that looks
like an attack on the review process. Use the repository's private security
advisory form ("Security" tab, "Report a vulnerability").

## Conduct

Be kind and be concrete. Maintainers may close a thread that is neither.
