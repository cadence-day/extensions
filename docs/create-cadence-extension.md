# Create an extension with `create-cadence-extension`

`create-cadence-extension` writes a new extension project: a manifest, a
widget or a card, tests on the fake host, and the scripts that run the same
checks a pull request to this repository runs. It needs Node 22.18 or later.

```bash
npx create-cadence-extension focus-timer
```

## The questions

| Question | Default | Flag |
| --- | --- | --- |
| Extension name: the manifest `id`, kebab-case (`focus-timer`) | none | first argument |
| Display name, shown in the gallery | from the name (`Focus timer`) | `--display-name` |
| Short description, one line | `A Cadence extension.` | `--description` |
| Author name | `git config user.name` | `--author` |
| Template | `blank` | `-t`, `--template` |
| TypeScript | yes | `--ts`, `--no-ts` |
| Capabilities to request | none | `-p`, `--permissions` (comma-separated, or `none`) |
| Package manager | the one that ran `npx` / `pnpm dlx` / `yarn dlx` / `bunx` | `--pm` |
| Initialise git | yes, unless the directory is already in a git repository | `--no-git` |
| Install dependencies | yes | `--no-install` |
| Directory | `./<name>` | `-d`, `--dir` |

`-y`, `--yes` asks nothing and takes the default for every flag you leave
out (a name is then required). `--force` lets it write into a non-empty
directory; without it the wizard asks, and `--yes` refuses.

## Templates

| Template | Surfaces | Lowest SDK (`engine.sdk`) |
| --- | --- | --- |
| `blank` | one Tier 2 widget in the hour sheet | `^1.1.0` |
| `widget` | a Tier 2 widget whose card opens a detail sheet (`hasDetail`, `{ action: "openDetail" }`) | `^1.1.0` |
| `metric-card` | one Tier 1 card (`timesliceMetrics`) over `health.hourly` steps, no component | `^1.3.0` |
| `preferences` | a Tier 2 widget and a boolean preference, read through the `preferences` prop | `^1.3.0` |

There is no "settings screen" template: an extension never draws one. The app
draws the switches an extension declares in `preferences`.

## Capabilities

| Capability | What the starter declares |
| --- | --- |
| `timeslice.context` | always (not with `metric-card`): the hour's start and end |
| `health.hourly` | `steps`, the fragment; the detail sheet sees 7 days |
| `calendar.events` | `time` only, the fragment; the detail sheet sees one day |
| `location.segments` | `place` precision, the fragment; the detail sheet sees 7 days |
| `storage.kv` | 16 KB on the phone |
| `links.open` | `https://example.com/`, to replace; never beside the three above (`^1.5.0`) |

Each one gets a `reason` (what the user reads before granting it) and, where
it reads or keeps data, a device-only `data` item. Rewrite the reasons in your
own words, and narrow each scope to what your extension needs.

`auth.oauth` and `network.fetch` are not offered: a provider extension names a
provider Cadence has registered, with fixed hosts and a keychain data item. Read
"Provider extensions" in [CONTRIBUTING.md](../CONTRIBUTING.md) and start from
`extensions/strava` or `extensions/github`.

## The generated project

```
manifest.json         capabilities, widgets, data, strings
locales/en.json       the same strings as manifest.locales.en (a test keeps them equal)
src/                  defineExtension, the widget, pure helpers, synthetic fixtures
__tests__/            the widget (or card) on the fake host, and the checker
scripts/validate.mjs  @cadence-day/extensions-check: manifest, source scan, dependencies
eslint.config.mjs     this repository's ESLint rules, the "never" list included
README.md, LICENSE (Apache-2.0), .gitignore, tsconfig.json, tsconfig.build.json
```

| Script | Runs |
| --- | --- |
| `dev` | `vitest`, re-running the tests on every change |
| `test` | `vitest run` |
| `typecheck` | `tsc --noEmit` |
| `lint` | `eslint .` |
| `validate` | the checker, against the SDK version installed |
| `build` | `tsc -p tsconfig.build.json` into `dist/` |

A standalone project is `cadence-ext-<id>`, `private` so it is not published
by accident; `npm pack` runs `validate` and `build` first. Generated inside a
checkout of this repository (`--dir extensions/<id>`), it is
`@cadence-day/ext-<id>`, public with provenance like the reference extensions,
and you run `npm install` at the repository root.

## Submitting

1. In your fork of this repository, run
   `npx create-cadence-extension <id> --dir extensions/<id>` (or copy your
   standalone project's `src/`, `__tests__/`, `locales/` and `manifest.json`
   into it).
2. From the root: `npm install`, `npm run build`, then
   `npm run lint && npm run typecheck && npm test && npm run check:manifest && npm run check:scan`.
3. `npm run changeset`, commit with `git commit -s`, and open a pull request.

## Guarantees

- No telemetry, and no network except the install you choose.
- Nothing is written until every answer is in; input that ends early writes
  nothing.
- Every path is checked to stay inside the target directory, and a symbolic
  link inside it is never written through.
- The package has no runtime dependencies.
