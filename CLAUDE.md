# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```sh
npm test                                  # node --test (auto-discovers test/)
node --test test/unit.test.js             # single file
node --test --test-name-pattern 'maskToken'   # single test by name
node src/cli.js --help                    # run the local CLI
```

The test script takes **no path argument on purpose**: `node --test test/*.test.js` relies on
shell glob expansion, which PowerShell does not do for external commands, so it fails on
Windows with Node 18 (Node 22 masks it by globbing internally). Bare `node --test` discovers
`test/` itself and behaves identically everywhere.

No build step, no lint config, no runtime dependencies — `src/` is what ships (`package.json` `files`).

### Testing safely

This tool writes to the global git config, gh's config, and the OS keychain. Never exercise write paths against real accounts. Redirect all four before experimenting:

```sh
export GSWAP_HOME=/tmp/gswap-dev
export GH_CONFIG_DIR=/tmp/gswap-dev/gh
export GIT_CONFIG_GLOBAL=/tmp/gswap-dev/gitconfig
export HOME=/tmp/gswap-dev
```

`gswap use <name> --dry-run` prints every write a switch would perform without doing any of them.

`npm test` covers pure logic only (arg parsing, hosts.yml parsing, name validation, masking). Tests must not touch the filesystem, network, or credential stores — keep new tests to that standard.

## Architecture

A profile is the *triple* that decides who GitHub thinks you are. Every command exists to keep those three in sync:

| Concern | Live location | Module |
| --- | --- | --- |
| gh CLI auth | `hosts.yml` in `ghConfigDir()` | `lib/ghconfig.js`, `lib/gh.js` |
| Commit identity | global `user.name` / `user.email` | `lib/git.js` |
| HTTPS push credential | OS keychain via git's credential helper | `lib/credentials.js` |

`commands/use.js` applies all three in that order and is the reference for what a "switch" means. Any new command that changes identity must handle all three or explicitly say which it skips.

Stored state lives under `gswapHome()` (`~/.gswap`, overridable via `GSWAP_HOME`): `state.json` holds the active profile name; `profiles/<name>/profile.json` holds host/login/git identity/token; `profiles/<name>/hosts.yml` is a verbatim copy of gh's file.

### Layers

- `src/cli.js` — hand-rolled arg parser (`parseArgs`, exported for tests) plus a command table. Value-taking flags are enumerated in `VALUE_FLAGS`; add there when introducing one. `--no-x` becomes `flags.x = false`. A value flag with nothing usable after it parses as `true`, which commands read as "prompt me securely" (this is why `--token` alone is the recommended form).
- `src/commands/*.js` — each exports `async (argv, flags) => exitCode` and owns its own `HELP` string, printed on `flags.help`. Errors are thrown; `cli.js` catches them, prints, and exits 1. Throwing `new Error('cancelled')` exits 130 quietly.
- `src/lib/*.js` — `ghinstall.js` (gh bootstrap), `update.js` (version check + install-method detection), `paths.js` (all path resolution, incl. gh's GH_CONFIG_DIR → XDG → platform-default order), `profiles.js` (profile/state CRUD), `util.js` (`run`, private-file writes, validation, masking), `ui.js` (colour, prompts, numbered picker, table), `github.js` (only ever `GET /user`, to verify a token and learn its login).

### Invariants that must be preserved

These are load-bearing, not style preferences (see CONTRIBUTING.md "Design rules"):

1. **Zero runtime dependencies.** The tool handles tokens; a small tree is the point. Dev deps are fine.
2. **Never parse-and-rewrite `hosts.yml`.** `ghconfig.js`'s parser is read-only, for display. gh's file is copied byte-for-byte on save and restore so unknown keys and formatting survive. A lossy YAML round-trip is the one bug that could destroy someone's real gh auth. When a token exists but no file can be copied (keyring-backed gh, or `--token`), generate one with `lib/hosts.js` `buildHostsYml`.
3. **Never touch a keychain directly.** All credential access goes through `git credential fill/approve/reject`, delegating to whatever helper the user configured. `readCredential` must keep `GIT_TERMINAL_PROMPT=0` and the askpass overrides, or a cache miss hangs instead of failing.
4. **Switching only ever stores, never erases.** `git credential approve` overwrites the host's entry, so erasing first is unnecessary — and would let a routine switch destroy a keychain entry the user still needs. Deletion belongs solely to `gswap remove --logout`, behind a confirmation.
5. **Cross-platform by default.** Windows, macOS, Linux. No shelling out to platform-specific tools, no assumed POSIX paths, and **no arrow-key TUIs** — raw-mode cursor rendering breaks in cmd.exe, Git Bash and CI, so pickers are numbered (`ui.js` `select`).
6. **Read tokens via `gh auth token`, not by parsing `hosts.yml`.** gh can keep credentials in the OS keyring, in which case its `hosts.yml` contains no token at all and parsing reports a false "no token found".
7. **Never `shell: true`.** `util.run` spawns without a shell so profile names and tokens can't be interpreted as shell syntax.
8. **Files that may hold a token go through `util.writePrivate`**, which opens `wx` with mode `0600` and renames into place — the content is never briefly world-readable.

`commands/add.js` browser sign-in is the single place that mutates live gh state as a side effect (`gh auth login` necessarily switches the active account). It snapshots the previous token/login/hosts.yml, warns the user first, and restores afterwards via `gh auth switch` or by writing the snapshot back. Keep that snapshot-and-restore intact on every early-return path.

## Conventions

- Token values must never be printed unmasked — use `util.maskToken`.
- `list` and `status` support `--json`; keep that shape stable, it's a scripting surface.
- `status` reads *live* system state rather than trusting `state.json`, so it can report drift (someone ran `gh auth logout`, edited `.gitconfig` by hand). Preserve that: don't shortcut it into reading the saved profile.
- `src/cli.js` reads its version from `package.json` at runtime — don't reintroduce a hardcoded constant, the update check compares against it.

## gh bootstrap and self-update

Both features are deliberately opt-in, and the constraints are the point:

- **`install-gh` is the one sanctioned exception to "no platform-specific tools"** (`lib/ghinstall.js`). It stays sanctioned only while it (a) never runs from an npm lifecycle hook — a global install must not escalate privileges or hit the network on its own, and (b) only auto-runs installers needing no elevation and no shell. Anything requiring `sudo`/admin, or shipped as a `.cmd`/`.ps1` shim, is `runnable: false` and gets printed for the user to run. Every command is a fixed literal with no interpolation.
- **Updates notify; they do not self-install.** gswap holds tokens, so replacing its own code without the user asking is off the table. `GSWAP_AUTO_UPDATE=1` opts in. The check must stay invisible to scripts: `shouldCheck` gates on `--json`, `CI`, `NO_UPDATE_NOTIFIER`/`GSWAP_NO_UPDATE_CHECK` and TTY, the notice goes to **stderr**, and the fetch is capped at 2s with a 24h cache. A failed check is never an error the user hears about.
- `detectInstallMethod` matches `/cellar/` for Homebrew, **not** `/homebrew/` — npm globals under a brew-installed node live in `/opt/homebrew/lib/node_modules` and are still npm. There's a test pinning that distinction.
- `util.run` swallows spawn *throws* (not just ENOENT) and reports them as `missing`, because Node refuses to spawn `.bat`/`.cmd` without a shell.

## Release process

`main` auto-publishes. `.github/workflows/publish.yml` fires on every push to
`main` but gates on whether `package.json`'s version already exists on npm, so
only a version bump actually publishes — don't "fix" that gate by making the
publish unconditional, it exists to keep ordinary merges green.

- Cutting a release = bump `package.json` `version`, merge to `main`. CI tests,
  publishes with `--provenance`, tags `vX.Y.Z`, opens a GitHub release.
- `.github/workflows/ci.yml` runs the matrix on **ubuntu + macOS + windows**.
  Keep all three: this project's real bugs have been platform-specific (path
  resolution, credential-helper scope, spawning `.cmd` shims), and a
  Linux-only matrix would have caught none of them.
- Auth is `secrets.NPM_TOKEN`, or npm Trusted Publishing (OIDC) if configured —
  in which case drop the secret and the `NODE_AUTH_TOKEN` env block.
- The npm package is **`gswap`**; `ghswap` on npm belongs to an unrelated
  author. `lib/update.js` derives the name from `package.json` for exactly this
  reason — never hardcode it, or the updater points users at their package.
