# Contributing to ghswap

Contributions are welcome — bug reports, fixes, docs, and new features alike.

## Getting set up

```sh
git clone https://github.com/ImadRashid/ghswap.git
cd ghswap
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
GHSWAP_HOME=/tmp/ghswap-dev node src/cli.js list
```

## Testing safely

**This tool writes to your git config, your gh config, and your OS keychain.** Please don't test destructive paths against your real accounts. Redirect all four of these when experimenting:

```sh
export GHSWAP_HOME=/tmp/ghswap-dev
export GH_CONFIG_DIR=/tmp/ghswap-dev/gh
export GIT_CONFIG_GLOBAL=/tmp/ghswap-dev/gitconfig
export HOME=/tmp/ghswap-dev        # so credential helpers resolve here too
```

`ghswap use <name> --dry-run` prints everything a switch would change without writing, which is usually enough to verify behaviour.

Unit tests (`npm test`) cover pure logic only — parsing, validation, masking. They never touch the filesystem or credential stores, and new tests should keep that property.

## Design rules

A few constraints keep this tool safe and portable. Please preserve them:

1. **Zero runtime dependencies.** It handles tokens; a small dependency tree is a feature. Dev dependencies are fine.
2. **Never parse-and-rewrite `hosts.yml`.** gh's config is copied verbatim. The included parser is read-only, for display. A lossy YAML round-trip could corrupt someone's real gh auth.
3. **Never write to a keychain directly.** All credential access goes through `git credential`, so the user's configured helper does the work on every platform.
4. **Switching must not delete anything.** `ghswap use` only stores. Credential deletion belongs solely in `ghswap remove --logout`, behind a confirmation.
5. **Cross-platform by default.** Code must work on Windows, macOS and Linux. No shelling out to platform-specific tools, no assuming POSIX paths, no arrow-key TUIs (they break in cmd.exe and Git Bash).

## Pull requests

- Branch off `main`.
- Keep the change focused; separate unrelated fixes into separate PRs.
- Add tests for logic that can be tested without system state.
- Run `npm test` before opening the PR.
- Describe what you changed and why. If it touches credential handling, say which platforms you tested on.

## Reporting bugs

Open an issue with your OS, Node version (`node --version`), git version, and the output of `ghswap doctor`.

**Never paste a token into an issue.** `ghswap status` masks tokens, but double-check any terminal output before posting it.

## Security issues

For anything involving token exposure or credential handling, please open a private security advisory via the repository's Security tab rather than a public issue.
