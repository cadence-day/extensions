# extensions/

One folder per extension, each an npm workspace named `@cadence-day/ext-<id>`
and published on its own version (outside the SDK's fixed group).

| Folder | Package | What |
| --- | --- | --- |
| [`calendar`](calendar/README.md) | `@cadence-day/ext-calendar` | Calendar events in the hour (widget) and the day's agenda (detail sheet). The template for a new extension. |
| [`health`](health/README.md) | `@cadence-day/ext-health` | One Tier 1 card per Health metric (13, no component) and seven days of a metric (detail sheet). The template for the zero-code route. |
| [`location`](location/README.md) | `@cadence-day/ext-location` | A map of the fragment (widget, SDK `Map`; a tap opens the full-screen map) and the day's journey, segment by segment (detail sheet), gated by a preference. |
| [`strava`](strava/README.md) | `@cadence-day/ext-strava` | Strava activities that started in the fragment (widget) and the seven days ending on its day (detail sheet). The reference for a provider extension: `auth.oauth`, `network.fetch`, `links.open`. |
| [`github`](github/README.md) | `@cadence-day/ext-github` | Your commits and pull requests in the fragment, by organization and repository (widget and detail sheet). The reference for `followUp`: a second round of `network.fetch` queries planned from the first. |
| [`linear`](linear/README.md) | `@cadence-day/ext-linear` | The Linear issues assigned to you that were started or completed in the fragment (widget, two groups, each row a link to the issue). A GraphQL provider extension: `network.fetch` `query-only`. |
| [`spotify`](spotify/README.md) | `@cadence-day/ext-spotify` | The tracks you played in the fragment (widget and detail sheet). A provider extension with the user's own client id: `auth.oauth` (direct), `network.fetch`, `links.open`. |
