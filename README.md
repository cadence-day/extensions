# Cadence extensions

The open library behind Cadence extensions: an SDK, a test harness and a
checker, plus the reference extensions (Calendar, HealthKit, Location) that
show how to use them. The Cadence app bundles reviewed, pinned versions of
these packages; it never downloads extension code at run time.

| Path | What | Status |
| --- | --- | --- |
| `packages/sdk` | `@cadence-day/extensions-sdk`: types, `defineExtension`, the capability catalogue | placeholder, extracted in R2 |
| `packages/testing` | `@cadence-day/extensions-testing`: fake host, fixtures, preview | placeholder, R2 |
| `packages/check` | `@cadence-day/extensions-check`: manifest validator and source scan | placeholder, R2 |
| `extensions/*` | one package per extension (`@cadence-day/ext-<id>`) | reference extensions arrive in E1 to E3 |

Nothing here is published yet. An extension reads only the data its manifest
declares, through the SDK, and has no network, secret, write or native access.

## Develop

Node 22, npm workspaces.

```bash
npm ci --ignore-scripts
npm run lint && npm run typecheck && npm test
npm run check:manifest && npm run check:scan && npm run test:fake-host
```

The last three are named stubs until the SDK lands. They pass only while the
repo holds no extension.

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md). Every commit needs a DCO sign-off
(`git commit -s`). A maintainer reviews every pull request.

## Licence

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
