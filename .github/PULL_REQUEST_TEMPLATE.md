<!-- Keep it small: one extension or one change per PR. -->

## What and why

<!-- What changes, and what an extension user or developer sees. -->

## Checklist

- [ ] Every commit is signed off (`git commit -s`), as yourself. This certifies the [Developer Certificate of Origin](https://developercertificate.org/).
- [ ] Apache-2.0: my code is mine to contribute, and any new dependency is named below with its licence.
- [ ] No secret, token, key or real personal data (calendar, health, location) anywhere, fixtures included. Fixtures are synthetic.
- [ ] The extension imports only `react`, the SDK and its own relative files, and has no runtime dependency beyond the SDK and React peers.
- [ ] No secret, write or native access, and none of `require`, `import()`, `eval`, `Function`, `globalThis`, `window`, `global`, `process`, `fetch`, `XMLHttpRequest`, `WebSocket`. No network, except a provider extension's declared `network.fetch` requests, which the engine makes (`auth.oauth`, registry hosts only, iOS only, never beside health, location or calendar).
- [ ] Every capability, metric and window is declared in `manifest.json` with a reason, and nothing is wider than needed.
- [ ] A changeset is committed (`npm run changeset`), or the PR is docs or CI only and a maintainer adds `no-changeset`.
- [ ] Tests run on the fake host, and the checks below pass locally.

```
npm run lint && npm run typecheck && npm test && npm run check:manifest && npm run check:scan
```

## Needs a new capability, SDK primitive or manifest field?

Say so here and open an issue first. Those are engine decisions made by the
maintainers; this PR will wait on that issue.

## New dependencies (name, version, licence)

<!-- "None" is the usual answer. -->
