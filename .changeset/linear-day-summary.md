---
"@cadence-day/ext-linear": minor
---

New `summary` flow widget: your day in Linear. Points done (sum of the estimates of the issues completed in the span), issues closed and started, and the projects and teams worked on. One query-only `POST api.linear.app/graphql` that adds `estimate`, `project { name }` and `team { name }` and asks for no titles. Nothing is stored. The Cadence app draws it on Log's day-complete footer (cadence-day/cadence-app#3030).
