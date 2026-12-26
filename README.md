# Cadence extensions

The open library behind Cadence extensions: an SDK, a test harness and a
checker, plus the reference extensions (Calendar, HealthKit, Location) that
show how to use them. The Cadence app bundles reviewed, pinned versions of
these packages; it never downloads extension code at run time.

| Path | What | Status |
| --- | --- | --- |
| `packages/sdk` | `@cadence-day/extensions-sdk`: types, `defineExtension`, the capability catalogue | publishable, `0.x` |
| `packages/testing` | `@cadence-day/extensions-testing`: fake host and preview | publishable, `0.x` |
| `packages/check` | `@cadence-day/extensions-check`: manifest validator and source scan | publishable, `0.x` |
| `packages/create-cadence-extension` | `create-cadence-extension`: `npx create-cadence-extension` scaffolds a new extension | publishable, own `0.x` version |
| `extensions/calendar` | `@cadence-day/ext-calendar`: the Calendar reference extension | publishable, own `0.x` version |
| `extensions/health` | `@cadence-day/ext-health`: the Health (HealthKit) reference extension | publishable, own `0.x` version |
| `extensions/location` | `@cadence-day/ext-location`: the Location reference extension | publishable, own `0.x` version |
| `extensions/*` | one package per extension (`@cadence-day/ext-<id>`) | |

The three packages are published to npm as built JavaScript plus `.d.ts`
(`dist/`), with provenance, from one fixed `0.x` version. An extension reads only the data its manifest
declares, through the SDK, and has no secret, write or native access. Since
SDK 1.2.0 a provider extension may read the user's own account at a provider
Cadence registered (`auth.oauth` plus `network.fetch`): the engine makes every
request and holds the token; extension code never makes a request. Since
SDK 1.3.0 the zero-code Tier 1 cards (`timesliceMetrics`) are typed and
checked, can open the extension's detail sheet, and set their rounding and a
locale-dependent unit; preferences declare what they switch off (`gates`). Since
SDK 1.4.0 `Map` draws markers with a radius and coloured routes, an
extension can open the engine's full-screen map (`openFullscreenMap`),
`location.segments` takes a `day` window and extra `fields`, and
`format.distance` writes distances in the user's units.

## Create an extension

```bash
npx create-cadence-extension my-extension
```

A wizard asks for the name, template (a widget, a widget with a detail sheet,
a Tier 1 metric card, or a widget with preferences), TypeScript or JavaScript
and the capabilities to request, then writes a project whose tests and checker
pass from the first run. `--yes` and flags make it non-interactive. See
[docs/create-cadence-extension.md](docs/create-cadence-extension.md).

## Develop

Node 22, npm workspaces.

```bash
npm ci --ignore-scripts
npm run build          # packages resolve each other through dist/
npm run lint && npm run typecheck && npm test
npm run check:manifest && npm run check:scan && npm run test:fake-host
```

The last three run the built `packages/check` and `packages/testing` over
every extension; each extension's own fake-host tests run in `npm test`.

## Releases

Every PR that changes package or extension source carries a changeset
(`npm run changeset`). After merges, a bot keeps one **Version packages** PR
open. When the owner merges it, the release workflow publishes the three
packages, and every extension with a new version, to npm with provenance,
tags, and creates GitHub releases, with no manual step. Extensions version on
their own, outside the SDK's fixed group. Only the owner merges into `main`; nobody runs `npm publish` by
hand. Details in [CONTRIBUTING.md](CONTRIBUTING.md).

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md). Every commit needs a DCO sign-off
(`git commit -s`). A maintainer reviews every pull request.

## Licence

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
