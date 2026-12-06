# Changesets

Every pull request that changes a package or an extension adds a changeset:

```bash
npm run changeset
```

Pick the packages, pick `patch` or `minor` (never `major`: the SDK stays `0.x`,
and a breaking change is a `minor`), and describe the change for the changelog.
Commit the generated `.changeset/*.md` file with the PR. A PR that only touches
docs or CI takes the `no-changeset` label instead.

The three SDK packages are versioned together ("fixed"): one version number.
After a merge to `main`, the release workflow opens or updates a "Version
packages" PR; merging it publishes.
