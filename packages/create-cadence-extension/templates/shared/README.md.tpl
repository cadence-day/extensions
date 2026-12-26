# {{displayName}}

{{summary}}

A [Cadence](https://github.com/cadence-day/extensions) extension, created with
`create-cadence-extension` from the **{{templateTitle}}** template: {{templateBlurb}}.

| | |
| --- | --- |
| Extension id | `{{id}}` |
| Package | `{{packageName}}` |
| Built against | SDK `{{engineSdk}}` (`engine.sdk` in `manifest.json`) |

## What it asks for

{{capabilityTable}}

Each capability is declared in `manifest.json` with the `reason` the user reads
before granting it. Ask for the least you need, and rewrite each reason in your
own words. The engine answers only what was declared and granted; an extension
never fetches, never writes outside its declared storage, and has no native
access.

## Develop

```bash
{{developBlock}}
```

Strings live in `locales/en.json` and are copied into `manifest.json` under
`locales.en`; a test keeps the two equal. Components read them with `t(key)`.

## Layout

```
{{layout}}
```

## Pack

```bash
{{runValidate}} && {{runTest}} && {{runBuild}}
npm pack --dry-run        # lists exactly what the package would contain
```

## Submit

The Cadence app bundles reviewed extensions only; it never downloads code at
run time. To submit this one:

{{submitSteps}}

The rules a reviewer checks are in the repository's
[CONTRIBUTING.md](https://github.com/cadence-day/extensions/blob/main/CONTRIBUTING.md).
A new capability, SDK primitive or manifest field needs an engine change in the
app, so open an issue first.

## Licence

Apache-2.0, see [LICENSE](LICENSE).
