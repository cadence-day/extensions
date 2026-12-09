---
"@cadence-day/extensions-sdk": minor
"@cadence-day/extensions-testing": minor
"@cadence-day/extensions-check": minor
---

SDK contract 1.5.0, additive over 1.4.0 (`contractVersion` stays 1): the optional manifest fields `author.email` (one plain address, `isPlainEmail`) and `reference` (one `https://` link to the documentation of the service the extension is built on, `referenceProblem`; a link only, never a network grant), the capability `links.open` (`{ hosts: [{ host, pathPrefix }] }`) and the press action `openLink` (`{ url }`), which `resolvePress` opens only for an `https:` URL on a declared host, inside its prefix at a segment boundary, with no user info, port, query string or fragment, at most 2048 characters (`checkLinkUrl`); anything else is ignored. `packages/check` validates all of it, refuses `certified`, `certifiedBy` and `verified` anywhere in a manifest (a manifest can't certify itself), refuses `links.open` beside sensor capabilities, sets the 1.5.0 floor, and reports a new links host or a wider prefix as a widening. The fake host records `openLink` presses (`linkOpens`) and exposes what the gallery reads (`about`).
