# create-cadence-extension

Scaffold a [Cadence](https://github.com/cadence-day/extensions) extension:

```bash
npx create-cadence-extension my-extension
```

It asks a few questions (name, display name, description, author, template,
TypeScript, capabilities, package manager, git, install) and writes a project
that passes its own tests and the extensions checker from the first run.
Every question has a flag, and `--yes` takes the defaults:

```bash
npx create-cadence-extension steps-card --template metric-card --yes
npx create-cadence-extension agenda -t widget -p calendar.events --no-install -y
```

`npx create-cadence-extension --help` lists every flag.

## Templates

Only what the SDK supports:

| Template | What you get |
| --- | --- |
| `blank` | One Tier 2 widget in the hour sheet, drawn with SDK primitives |
| `widget` | An hour-sheet widget that opens its own detail sheet on a tap, like Calendar |
| `metric-card` | A Tier 1 card the app draws from Apple Health (`health.hourly`), no component code |
| `preferences` | A widget plus a switch the app's own settings screen draws; the widget reads its value |

An extension cannot draw a settings screen of its own: the app draws the
switches an extension declares as `preferences`.

## Capabilities

None by default. `timeslice.context` (the hour itself) is always declared,
except by `metric-card`, which declares `health.hourly`. You may add
`health.hourly`, `calendar.events`, `location.segments`, `storage.kv` and
`links.open` (never beside the three sensor capabilities). Provider extensions
(`auth.oauth`, `network.fetch`) name a provider Cadence registers, so they are
not offered; start from `extensions/strava` or `extensions/github` instead.

## What it writes

`manifest.json`, `locales/en.json`, `src/`, `__tests__/` (tests on the fake host
from `@cadence-day/extensions-testing`), `README.md`, `LICENSE` (Apache-2.0),
`.gitignore`, `eslint.config.mjs`, `scripts/validate.mjs` and the scripts
`dev`, `test`, `typecheck`, `lint`, `validate` (the checker from
`@cadence-day/extensions-check`) and `build`.

Run inside a checkout of `cadence-day/extensions` with
`--dir extensions/<id>`, the package is named `@cadence-day/ext-<id>` and set
up to be published from the repository like the reference extensions.

## Safety

- No telemetry. No network, except the dependency install you opt into.
- Nothing is written before the last answer, and nothing outside the target
  directory; a symbolic link inside it is never written through.
- A non-empty directory is refused unless you confirm (or pass `--force`).
- No runtime dependencies: `node:readline` and `node:util` only.

## Licence

Apache-2.0, see [LICENSE](LICENSE).
