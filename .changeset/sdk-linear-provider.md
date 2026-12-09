---
"@cadence-day/extensions-sdk": patch
"@cadence-day/extensions-testing": patch
"@cadence-day/extensions-check": patch
---

`OAUTH_PROVIDERS` lists Linear: flow `broker` (owner decision 9), scope `read`, and one host, `api.linear.app` with prefix `/graphql`, `POST`, `graphql: "query-only"` (PRD 11.6). Data only: no type, rule or contract change, `SDK_VERSION` stays 1.5.0. It mirrors the broker's Linear entry (cadence-app-database PR #30) and the engine registry entry the app adds (cadence-app#2451).
