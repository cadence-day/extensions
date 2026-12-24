# @cadence-day/ext-github

What you did on GitHub next to the fragments you log: your commits and the
pull requests you opened, merged or reviewed, by organization and repository.
The reference for `followUp` (SDK 1.6.0): a second round of requests planned
from the first. Built against SDK `^1.6.0`.

Developer: Bruno Adam (bruno@cadence.day). Built on
[GitHub's GraphQL API](https://docs.github.com/en/graphql) (`reference`).
Whether Cadence certifies it is decided in the app, never in this manifest.

## What it shows

| Surface | Key | What |
| --- | --- | --- |
| Widget (flow) | `work` | Totals ("4 commits · 1 merged · 1 reviewed", zero parts left out), up to three pull requests, then up to three repositories you committed to, as `organization/repository`. |
| Detail sheet | `work` | Totals, then organization, repository, its pull requests and commits with their times, then what is counted. |

- A tap on a pull request opens it on GitHub (`openLink`). A tap anywhere else
  on the card opens the sheet.
- One pull request is one row, in its latest state: merged, then opened, then
  reviewed. The totals count each thing that happened.
- **Hide private names** (off by default) replaces the name, owner, titles and
  numbers of private work with "Private repository" and "Private pull
  request". The row still opens the pull request.

| State | What you read |
| --- | --- |
| Not connected | Connect GitHub in Settings, Extensions |
| No repository, or a refused permission | Choose which repositories Cadence can see in Settings, Extensions. Your organization may need to approve Cadence |
| GitHub lists only public repositories | Your public work, and the same hint in the sheet. With nothing to show: "No public GitHub activity in this fragment", and the hint |
| Nothing done | No GitHub activity in this fragment |
| A limit was hit, or an answer is missing | "At least 40 commits". A total that would read zero says "Some of your work could not be read" |
| Offline or rate limited | Can't reach GitHub right now |
| Access withdrawn | the app's own `unavailable.reconnect` |

## Which commits count

Every commit GitHub links to your account whose **author date** is in the
fragment (at or after its start, before its end), on every branch and in your
pull requests, once:

- by id, on however many branches it is;
- a rebased or amended copy (same author date, later commit date) is the same
  work as its original;
- the merge or squash commit GitHub makes for your pull request is left out
  when the pull request has commits of yours: those count, when you wrote them.

**Not counted**, and the sheet says so: repositories Cadence has no access to,
commits you have not pushed, branches deleted before Cadence reads them
(unless they had a pull request), and commits whose email is not linked to
your GitHub account.

## The permission called "Contents"

GitHub calls this permission "Contents". It would allow reading code. Cadence
only asks for commit titles, times and counts.

GitHub has no permission for commits alone. The documents in
[`src/queries.ts`](src/queries.ts) are all this extension can send, and a test
parses them: no blob, tree, file, diff or patch field, and none that is not on
the test's list.

## The requests

Both surfaces make two rounds of `POST https://api.github.com/graphql`:

1. **`Start`**: your id and login; the 100 repositories pushed to last, with
   the tips of their branches (200 for the first eight, five for the others);
   how much was committed since; the heads of your merged pull requests.
2. **`followUp`**, planned in [`src/plan.ts`](src/plan.ts):
   - `Pulls`: your pull requests opened, merged and reviewed, with commits.
   - `Commits`: `history(author: { id }, since, until)` of every branch that
     moved since the fragment began and is not the head of a pull request
     already read. A busy default branch is read in slices of time, so that
     no page of 100 is full.
   - `Later`: commits of pull requests opened after the fragment, since a
     squash merge leaves them nowhere else.
   - `Branches`: branches past the ones round one listed.
   - `Titles`: commit titles, for the sheet only. Without them the count is
     the same and a row shows a time.

A recent fragment takes three to six requests. A month-old one in a repository
with thousands of commits since takes about 20. At most 30, and `perHour` is
120.

**"At least"** is shown only when something was really left out: more than 100
repositories pushed to since, more than 400 branches in a repository (205 past
the first eight), a full page that can hide work, more than 80 pull requests,
or an answer that did not come.

## What it asks for

| Capability | Scope | Why |
| --- | --- | --- |
| `auth.oauth` | `github`, no scopes, PKCE `S256`, the Cadence broker | A GitHub App carries its own read permissions, and you pick the repositories. The token stays in the Keychain; the extension never sees it. |
| `network.fetch` | `api.github.com`, `/graphql`, `POST`, `query-only`, 512 KB, 120 an hour | The queries above. The engine refuses a mutation before sending. |
| `links.open` | `github.com`, `/` | A tap on a pull request. The prefix is `/` because the owner is the first path segment; the extension links only to `/<owner>/<repository>/pull/<number>`. |

| Item | Store | Retention |
| --- | --- | --- |
| `oauth.token` | device Keychain, outside backup | until you disconnect |
| `github.work` | memory only | not stored |

GitHub allows 5,000 GraphQL points an hour per user
([limits](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api)).
No GitHub logo is used: the icon is a generic `git-pull-request`.

## Develop

From the repository root:

```bash
npm ci --ignore-scripts && npm run build
npm test -w extensions/github            # runs in UTC, America/New_York and Asia/Kolkata
npm run check:manifest && npm run check:scan
```

Tests never call GitHub. A fake one (`__tests__/fakeGithub.ts`) runs the
extension's own documents over made-up repositories, with GitHub's page limits.
