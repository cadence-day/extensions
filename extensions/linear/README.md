# @cadence-day/ext-linear

Your Linear issues next to the fragments you log: on each fragment, the
issues assigned to you that were started and those completed in it, each a
link to the issue. The second provider extension, and the reference for a
GraphQL provider: a sign-in the engine owns (`auth.oauth`), one query-only
request the engine makes (`network.fetch`) and links out (`links.open`), SDK
primitives only. Built against SDK `^1.5.0`.

Developer: Bruno Adam (bruno@cadence.day). Built on the
[Linear API](https://linear.app/developers) (`reference`). Whether Cadence
certifies it is decided in the app, never in this manifest.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Widget (flow, Tier 2) | `tasks` | Two groups, **Started** and **Completed**. Each row shows only the issue's title and its identifier (`CAD-123`), and a tap opens the issue on linear.app. At most five per group, then "+N more". A group with nothing in it is not drawn. |
| Widget (flow, Tier 2) | `summary` | Your day in Linear: **points done** (the sum of the estimates of the issues completed in the span; an issue with no estimate counts as closed and adds no points), issues **closed** and **started**, and the **projects** and **teams** worked on (most issues first, at most three, then "+N more"). One query-only POST asking for `identifier`, `startedAt`, `completedAt`, `estimate`, `project { name }` and `team { name }`, no titles. The app draws it for the day on Log's day-complete footer only (cadence-app#3030); empty when nothing was started or completed. |

There is no detail sheet.

**How an issue is placed**, from its current `startedAt` and `completedAt`
(Linear sets them when the issue enters a started or a completed status):

- The fragment is half-open: an instant at or after its start and before its
  end. An issue on the end instant belongs to the next fragment.
- **Completed**: `completedAt` is in the fragment, wherever it started. An
  issue started and completed in the same fragment is listed once, here.
- **Started**: `startedAt` is in the fragment, and it was not completed in
  it (still open, or completed later).
- A **reopened** issue has no `completedAt` (Linear clears it), so it is
  never Completed; it is Started only when its current `startedAt` is in the
  fragment. Moving an issue back to backlog clears `startedAt` too. The widget
  reads Linear live, so it shows Linear's state now, not a history.
- Each group is in time order, then by identifier.

States, all quiet: not connected is a line pointing to Settings, never a
sign-in prompt (`ext.linear.empty.notConnected`); a refused refresh or a
second 401 is the engine's `unavailable.reconnect`; the kill switch is
`unavailable.disabled`; a 429 or a `RATELIMITED` error says Linear is busy
(`ext.linear.empty.rateLimited`); offline, a timeout or any other GraphQL
`errors` array is the engine's `no-data`; nothing in the fragment is
`ext.linear.empty.none`.

Sample mode (gallery and edit mode previews) draws invented issues from
`src/fixtures.ts`; a press does nothing there.

## The query

One `POST https://api.linear.app/graphql` per fragment. The document is a
constant (`TASKS_QUERY`); the fragment's bounds are variables, as UTC
instants, so it reads the same in every time zone:

```graphql
query FragmentTasks($start: DateTimeOrDuration!, $end: DateTimeOrDuration!, $first: Int!) {
  viewer {
    assignedIssues(
      first: $first
      filter: { or: [{ startedAt: { gte: $start, lt: $end } }, { completedAt: { gte: $start, lt: $end } }] }
    ) {
      nodes {
        identifier
        title
        url
        startedAt
        completedAt
      }
    }
  }
}
```

`first` is 50, Linear's default page: a fragment with more than 50 of your
issues started or completed shows the first 50. Its complexity is about 76
points (Linear's limit is 10,000 a query). The widget cuts to the fragment
again in code, so a wider answer never shows an issue outside it.

## What it asks for

| Capability | Scope | Why |
| --- | --- | --- |
| `auth.oauth` | `linear`, `read`, PKCE `S256`, the Cadence broker | Read the issues assigned to you. Never `write` or any create scope. The token stays in the Keychain; the extension never sees it. |
| `network.fetch` | `api.linear.app`, `/graphql`, `POST`, `query-only`, 64 KB, 60 an hour | The one query above. The engine refuses a mutation or a subscription before sending, attaches the token, refreshes once on a 401 and retries once. |
| `links.open` | `linear.app`, `/` | A tap on a row opens the issue's `url` in the in-app browser. The prefix is `/` because the workspace is the first path segment. A URL Linear returns outside `https://linear.app/` is drawn without a link. |

It declares no `storage.kv` and no `timeslice.context`: the widget's context
already carries the fragment, and nothing is cached.

| Item | Store | Retention |
| --- | --- | --- |
| `oauth.token` | device Keychain, outside backup | until you disconnect |
| `linear.issues` | memory only | not stored |

## Linear's terms

- **Rate limits** ([Rate limiting](https://linear.app/developers/rate-limiting)):
  an OAuth app gets 5,000 requests and 2,000,000 complexity points an hour
  per user, and at most 10,000 points a query. Over a limit Linear answers
  429 with an `errors` entry whose code is `RATELIMITED`. The manifest's
  `perHour: 60` keeps one device far below that.
- **Errors** ([GraphQL API](https://linear.app/developers/graphql)): a 200
  can carry an `errors` array beside partial data. The widget draws nothing
  then, rather than a list that may be missing issues.
- **Brand** ([Brand guidelines](https://linear.app/brand)): "Linear" is one
  word with a capital L, never "Linear app". No Linear logo, wordmark or icon
  is used (the icon is a generic `list-checks`), and nothing suggests Linear
  endorses Cadence. Linear asks for no attribution line.
- **API use** ([Terms of service](https://linear.app/terms), 2.3): Linear
  may set limits on API use and suspend access; Cadence reads only the
  signed-in user's own assigned issues.

## Layout

```
manifest.json      the manifest (cadence-ext-check validates it)
locales/en.json    English strings, the same table as manifest.locales.en (read through `t`)
src/index.ts       defineExtension: manifest and widget
src/widget.tsx     the tasks widget
src/issues.ts      pure logic: the query, parsing, the errors, Started and Completed
src/i18n.ts        reasons, titles and row labels
src/fixtures.ts    synthetic sample data
__tests__/         tests on the fake host and fake provider account (@cadence-day/extensions-testing)
```

## Develop

From the repository root:

```bash
npm ci --ignore-scripts && npm run build
npm test -w extensions/linear            # runs in UTC, America/New_York and Asia/Kolkata
npm run check:manifest && npm run check:scan
```

Tests never call Linear or the broker: a fake Linear applies the query's
filter to synthetic issues, with a fake token.
