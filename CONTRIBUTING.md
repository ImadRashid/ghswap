# Contributing to gswap

Contributions are welcome — bug reports, fixes, docs, and new features alike.

## Getting set up

```sh
git clone https://github.com/ImadRashid/gswap.git
cd gswap
npm install     # no runtime deps; this just sets up the workspace
npm test
```

Requires Node 18+. There is no build step — the source in `src/` is what ships.

## Running your local copy

```sh
node src/cli.js --help
```

To test it as an installed command without touching your real setup, point it at a throwaway directory:

```sh
GSWAP_HOME=/tmp/gswap-dev node src/cli.js list
```

## Testing safely

**This tool writes to your git config, your gh config, and your OS keychain.** Please don't test destructive paths against your real accounts. Redirect all four of these when experimenting:

```sh
export GSWAP_HOME=/tmp/gswap-dev
export GH_CONFIG_DIR=/tmp/gswap-dev/gh
export GIT_CONFIG_GLOBAL=/tmp/gswap-dev/gitconfig
export HOME=/tmp/gswap-dev        # so credential helpers resolve here too
```

`gswap use <name> --dry-run` prints everything a switch would change without writing, which is usually enough to verify behaviour.

Unit tests (`npm test`) cover pure logic only — parsing, validation, masking. They never touch the filesystem or credential stores, and new tests should keep that property.

## Design rules

A few constraints keep this tool safe and portable. Please preserve them:

1. **Zero runtime dependencies.** It handles tokens; a small dependency tree is a feature. Dev dependencies are fine.
2. **Never parse-and-rewrite `hosts.yml`.** gh's config is copied verbatim. The included parser is read-only, for display. A lossy YAML round-trip could corrupt someone's real gh auth.
3. **Never write to a keychain directly.** All credential access goes through `git credential`, so the user's configured helper does the work on every platform.
4. **Switching must not delete anything.** `gswap use` only stores. Credential deletion belongs solely in `gswap remove --logout`, behind a confirmation.
5. **Cross-platform by default.** Code must work on Windows, macOS and Linux. No shelling out to platform-specific tools, no assuming POSIX paths, no arrow-key TUIs (they break in cmd.exe and Git Bash).

## Pull requests

- Branch off `main`.
- Keep the change focused; separate unrelated fixes into separate PRs.
- Add tests for logic that can be tested without system state.
- Run `npm test` before opening the PR.
- Describe what you changed and why. If it touches credential handling, say which platforms you tested on.

## Releasing

Releases are automated. Merging to `main` runs `.github/workflows/publish.yml`,
which publishes to npm **only when `package.json` has a version that isn't on
npm yet** — ordinary merges are a no-op, so nothing turns red when you haven't
bumped anything.

To cut a release:

1. Bump `version` in `package.json` (that field is the single source of truth —
   `gswap --version` and the update check both read it at runtime).
2. Merge to `main`.

CI then runs the tests, publishes with [npm provenance](https://docs.npmjs.com/generating-provenance-statements),
pushes a `vX.Y.Z` tag and opens a GitHub release with generated notes.

Publishing needs an `NPM_TOKEN` repository secret — a granular npm access token
with publish rights for `gswap`. If you configure npm Trusted Publishing for the
package instead, delete the secret and the `NODE_AUTH_TOKEN` env block; OIDC
handles auth on its own.

## Reporting bugs

Open an issue with your OS, Node version (`node --version`), git version, and the output of `gswap doctor`.

**Never paste a token into an issue.** `gswap status` masks tokens, but double-check any terminal output before posting it.

## Security issues

For anything involving token exposure or credential handling, please open a private security advisory via the repository's Security tab rather than a public issue.
