# gswap

Switch between multiple GitHub accounts from one command line — on Windows, macOS and Linux.

If you have a work account and a personal account (or a client account, or a bot account), `gswap` saves each one as a named profile and swaps all three things that actually decide *who GitHub thinks you are*:

| What | Where it lives |
| --- | --- |
| `gh` CLI auth | `~/.config/gh/hosts.yml` (`%AppData%\GitHub CLI\hosts.yml` on Windows) |
| Commit identity | global `user.name` / `user.email` |
| HTTPS push credentials | your OS keychain, via git's credential helper |

Swapping only one of those is the usual source of "why did I just commit as the wrong person" — so `gswap` does all three together.

## Install

```sh
npm install -g gswap
```

Requires Node 18+ and git. The `gh` CLI is optional — without it, `gswap` still manages your git identity and HTTPS credentials.

## Quick start

```sh
# 1. Capture the account you're already signed into
gswap import work

# 2. Add your other account (prompts for a token, hidden input)
gswap add personal

# 3. Switch whenever you need to
gswap use personal
```

Step 1 needs the `gh` CLI, since it reads the login gh already holds. Without
gh, skip it and start at step 2 — or run `gswap install-gh` first.

Run `gswap use` with no name for an interactive picker:

```
Switch to which account?
  1) personal (current)  alice@github.com
  2) work                alice-corp@github.com

Select a number (or q to cancel):
```

## Signing in

You sign in through your browser, the same flow as `gh auth login` — there's no access token to create by hand.

- `gswap import` reuses the credential you're **already** signed in with. Nothing to enter at all.
- `gswap add` opens your browser to authorise the new account, then saves it.

Because signing in a second account necessarily changes which account `gh` is active as, `gswap add` tells you before it starts and restores your previous login once the new credential is captured.

<details>
<summary>Using a personal access token instead</summary>

Browser sign-in needs the [`gh` CLI](https://cli.github.com). Without it — or for a bot / CI account — pass a token directly:

```sh
gswap add ci --token ghp_xxxxxxxxxxxx
```

Create one at **Settings → Developer settings → Personal access tokens**:

- **Classic token:** tick `repo`, `read:org`, `gist`, and `workflow` for full functionality.
- **Fine-grained token:** works for git push and most API calls; some `gh` subcommands still expect a classic token.

Omit the value (`gswap add ci --token`) and you'll be prompted with hidden input, so the token stays out of your shell history.

</details>

Either way, `gswap` verifies the credential against the GitHub API before saving, so a bad token fails immediately rather than at your next push. Pass `--no-verify` to skip that when offline.

## Commands

| Command | What it does |
| --- | --- |
| `gswap import [name]` | Save the account you're currently logged into |
| `gswap add [name]` | Save another account (prompts for a token) |
| `gswap use [name]` | Switch to a profile; interactive if no name given |
| `gswap list` | List saved profiles, marking the active one |
| `gswap status` | Show what gh, git and your keychain actually report right now |
| `gswap remove [name]` | Delete a profile |
| `gswap doctor` | Check this machine's setup and suggest fixes |
| `gswap install-gh` | Install the GitHub CLI, if you want browser sign-in |
| `gswap upgrade` | Update gswap to the latest published version |

`list` and `status` accept `--json` for scripting.

### See before you switch

```sh
gswap use personal --dry-run
```

Prints every file and credential entry it *would* touch and writes nothing. Good for the first run on a new machine.

### Checking for drift

`gswap status` reads live state rather than trusting its own record, so it catches the case where something changed underneath it — someone ran `gh auth logout`, or edited `.gitconfig` by hand:

```
! gh is authenticated as "alice" but the active profile is "alice-corp".
  Re-apply with: gswap use work
```

## Installing the GitHub CLI

`gh` is optional, but it's what makes browser sign-in and `gswap import`
possible. If you don't have it:

```sh
gswap install-gh
```

This picks the right package manager for your machine — winget on Windows,
Homebrew on macOS, apt/dnf/pacman and friends on Linux — and shows you the
exact command before running anything.

It is a command you run, never something that happens during
`npm install`. Two reasons: installing software shouldn't be a side effect of
adding a dependency, and anything needing `sudo` or admin rights should be
your decision, not a package's. Where elevation *is* required, `gswap` prints
the command and steps back rather than invoking `sudo` on your behalf.

## Staying up to date

`gswap` checks npm for a newer version once a day and prints a one-line
notice when there is one:

```
gswap 0.1.0 -> 0.2.0 is available. Run gswap upgrade
```

```sh
gswap upgrade          # update now
gswap upgrade --check  # just tell me, don't install
```

`upgrade` works out how gswap was installed — npm, pnpm, bun, volta,
Homebrew — and uses the matching command, so it won't fight your package
manager. Your profiles and active selection survive an upgrade untouched.

**It notifies; it doesn't silently self-update.** This tool holds your GitHub
tokens, and new code arriving unannounced would run against those credentials
before you'd had a chance to look at it. If you'd rather it just handle
itself, opt in:

| Variable | Effect |
| --- | --- |
| `GSWAP_AUTO_UPDATE=1` | Run the upgrade automatically when one is found |
| `GSWAP_NO_UPDATE_CHECK=1` | Never check at all |
| `NO_UPDATE_NOTIFIER=1` | Same, following the common convention |

The check is skipped automatically under `CI`, with `--json`, and whenever
output isn't a terminal — so it can't slow a script down or leak a banner into
piped output. Results are cached for 24 hours in `~/.gswap/update-check.json`.

## Where things are stored

Profiles live in `~/.gswap/profiles/<name>/`:

```
~/.gswap/
  state.json            # which profile is active
  update-check.json     # cached result of the daily version check
  profiles/
    work/
      profile.json      # host, login, git identity, token
      hosts.yml         # verbatim copy of gh's config
```

Set `GSWAP_HOME` to move that directory elsewhere.

## Security notes

Worth being straight about, since this tool holds tokens:

- **Tokens are stored on disk in plain text** inside `~/.gswap`, the same way `gh` itself stores them in `hosts.yml`. Files are created with `0600` (owner read/write only) on macOS and Linux; on Windows they inherit your user profile's ACLs. Anyone with read access to your user account can read them — this is a convenience tool, not a secrets vault.
- **Switching never deletes credentials.** `gswap use` only ever *stores*; it doesn't erase the entry it's replacing. A routine switch cannot destroy a keychain entry you still need.
- **Deletion is always explicit.** `gswap remove` deletes gswap's own copy of a token and leaves your OS keychain alone unless you pass `--logout`, which asks for confirmation first.
- **Removing a profile does not revoke the token.** Revoke it at github.com/settings/tokens if it's no longer needed.
- **Don't commit `~/.gswap`** to a dotfiles repo.

## How it works

No magic and no reimplemented credential stores:

- **gh auth** — your `hosts.yml` is copied verbatim per profile and copied back on switch. Nothing is parsed and re-serialised, so unknown keys and formatting survive untouched.
- **HTTPS credentials** — driven through `git credential approve`, which delegates to whatever helper you already use: Credential Manager on Windows, Keychain on macOS, libsecret or `store` on Linux. `gswap` never writes to a keychain directly.
- **git identity** — plain `git config --global`.

Zero runtime dependencies.

## Troubleshooting

**`git push` still asks for a password**
No credential helper is configured. `gswap doctor` will tell you, and the fix is one line:

```sh
# Windows
git config --global credential.helper manager
# macOS
git config --global credential.helper osxkeychain
# Linux
git config --global credential.helper store
```

**`gswap import` says it found no token**
It means `gh` isn't signed in to that host — run `gh auth login` and try again. (A keyring-backed `gh` is fine: `gswap` asks `gh auth token` for the credential rather than parsing `hosts.yml`, so tokens kept in your OS keyring are found normally.)

**Pushes still use the wrong account over SSH**
`gswap` manages HTTPS, not SSH keys. Either switch your remotes to HTTPS, or configure per-account SSH keys with `Host` aliases in `~/.ssh/config`.

## Contributing

Contributions are welcome — bugs, fixes, docs, features. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, how to test safely without touching your real accounts, and the design rules that keep this tool portable.

## License

[MIT](LICENSE) — free to use, modify, distribute, and sell, commercially or otherwise. No warranty.
