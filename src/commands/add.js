import {
  ghAuthLoginInteractive,
  ghCurrentLogin,
  ghInstalled,
  ghSupportsSwitch,
  ghSwitch,
  ghToken,
} from '../lib/gh.js';
import { readLiveHosts, writeLiveHosts } from '../lib/ghconfig.js';
import { readIdentity } from '../lib/git.js';
import { verifyToken } from '../lib/github.js';
import { buildHostsYml } from '../lib/hosts.js';
import { getActive, profileExists, readProfile, readProfileHosts, writeProfile, writeProfileHosts } from '../lib/profiles.js';
import { pickInstaller, runInstaller } from '../lib/ghinstall.js';
import { hasCommand, isValidProfileName, maskToken } from '../lib/util.js';
import { ask, askSecret, bold, confirm, dim, info, success, warn, yellow } from '../lib/ui.js';

const HELP = `Usage: gswap add [name] [options]

Save a GitHub account as a profile.

By default this signs you in through your browser, the same way
"gh auth login" does — no personal access token to create by hand.

Options:
  --token <token>    Use a personal access token instead of the browser
  --host <host>      GitHub host (default: github.com)
  --name <name>      git user.name for this profile
  --email <email>    git user.email for this profile
  --no-verify        Skip contacting the GitHub API to validate the token
  -h, --help         Show this help

Browser sign-in temporarily changes which account gh is signed into, in
order to capture the new credential. Your previously active profile is
restored afterwards, and gswap tells you before it starts.`;

export async function add(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const host = flags.host || 'github.com';
  let name = argv[0];

  if (!name) {
    name = await ask('Profile name (e.g. work, personal)');
  }
  if (!isValidProfileName(name)) {
    throw new Error(
      `Invalid profile name "${name}". Use letters, numbers, dot, dash or underscore (max 64 chars).`,
    );
  }

  if (profileExists(name)) {
    const overwrite = await confirm(`Profile "${name}" already exists. Overwrite it?`);
    if (!overwrite) {
      info('Cancelled.');
      return 1;
    }
  }

  // Decide how to obtain the credential. Browser sign-in is the default
  // because almost nobody creates PATs by hand; --token is the escape hatch
  // for machines without gh, or for bot/CI accounts.
  //
  // `--token` with no value parses as `true`, meaning "prompt me" — that is
  // the recommended form, since a token passed inline lands in shell history.
  const wantsToken = Boolean(flags.token);
  let token = typeof flags.token === 'string' ? flags.token : null;
  let capturedLogin = null;
  // How the credential was *actually* obtained, which is a different question
  // from which flag was passed: the no-gh fallback lands on the token path
  // without --token ever being given.
  let tokenSource = wantsToken ? 'token' : 'browser';

  if (wantsToken && !token) {
    token = await promptForToken(host);
  } else if (!wantsToken) {
    let canBrowser = ghInstalled();

    if (!canBrowser) {
      warn('gh is not installed, so browser sign-in is unavailable.');
      info('');
      canBrowser = await offerGhInstall(flags);
      if (!canBrowser) {
        info(dim('  Falling back to a personal access token.'));
        info('');
        token = await promptForToken(host);
        tokenSource = 'token';
      }
    }

    if (canBrowser) {
      const captured = await captureViaBrowser(host, flags);
      if (!captured) return 1;
      token = captured.token;
      capturedLogin = captured.login;
    }
  }

  if (!token) throw new Error('No token obtained; the profile was not saved.');

  let login = capturedLogin;
  let apiEmail = null;
  let apiName = null;

  if (flags.verify === false) {
    warn('Skipping token verification (--no-verify).');
  } else {
    info(dim('Verifying with GitHub...'));
    const result = await verifyToken(token, host);
    if (!result.ok) {
      if (result.offline) {
        warn(result.reason);
        const proceed = await confirm('Save the profile anyway?', { default: false });
        if (!proceed) return 1;
      } else {
        throw new Error(`${result.reason} The profile was not saved.`);
      }
    } else {
      login = result.login;
      apiEmail = result.email;
      apiName = result.name;
      success(`Signed in as ${bold(login)}${result.scopes.length ? dim(` (scopes: ${result.scopes.join(', ')})`) : ''}`);
    }
  }

  // Fall back to the current global git identity so a profile is never saved
  // with an empty identity the user did not intend.
  const current = readIdentity();
  const gitName =
    flags.name || (await ask('git user.name', { default: apiName || current.name || login || '' }));
  const gitEmail =
    flags.email ||
    (await ask('git user.email', {
      default: apiEmail || (login ? `${login}@users.noreply.github.com` : current.email || ''),
    }));

  writeProfile(name, {
    host,
    login,
    git: { name: gitName || null, email: gitEmail || null },
    token,
    createdAt: new Date().toISOString(),
    addedVia: tokenSource,
  });
  writeProfileHosts(name, buildHostsYml(host, login, token));

  info('');
  success(`Saved profile ${bold(name)}`);
  info(`  host   ${host}`);
  if (login) info(`  login  ${login}`);
  if (gitName) info(`  name   ${gitName}`);
  if (gitEmail) info(`  email  ${gitEmail}`);
  info(`  token  ${maskToken(token)}`);
  info('');
  info(`Switch to it with: ${bold(`gswap use ${name}`)}`);
  return 0;
}

/**
 * Offer to install gh in the middle of `add`, since that is exactly where the
 * absence is felt. Returns true only once gh is genuinely on PATH, so the
 * caller can fall straight through to the token prompt otherwise.
 */
async function offerGhInstall(flags) {
  if (flags.dryRun) return false;

  const installer = pickInstaller();
  if (!installer || !installer.runnable) {
    info(dim('  Run "gswap install-gh" to set it up for next time.'));
    return false;
  }

  const go = await confirm(`Install gh now with ${installer.manager}?`, { default: true });
  if (!go) return false;

  info('');
  const res = runInstaller(installer);
  if (!res.ok) {
    warn('gh could not be installed; continuing without it.');
    return false;
  }
  if (!hasCommand('gh')) {
    warn('gh was installed but is not on PATH yet.');
    info(dim('  Open a new terminal to pick it up.'));
    return false;
  }

  success('Installed gh.');
  return true;
}

async function promptForToken(host) {
  const settingsHost = host === 'github.com' ? 'github.com' : host;
  info(bold('Create a personal access token'));
  info(dim(`  https://${settingsHost}/settings/tokens`));
  info(dim('  Classic token scopes for full CLI use: repo, read:org, gist, workflow'));
  info('');
  return askSecret('Paste your personal access token');
}

/**
 * Sign in through the browser and capture the resulting credential.
 *
 * `gh auth login` necessarily changes gh's active account, so this is the one
 * place gswap mutates live gh state as a side effect. We say so up front,
 * snapshot what was there, and put it back afterwards.
 */
async function captureViaBrowser(host, flags) {
  const previousToken = ghToken(host);
  const previousLogin = previousToken ? ghCurrentLogin(host) : null;
  const previousHosts = readLiveHosts();
  const activeProfile = getActive();

  info('');
  info(bold('Browser sign-in'));
  info(`  gh will open ${dim(`https://${host}`)} for you to authorise the new account.`);
  if (previousLogin) {
    info(`  You are currently signed in as ${bold(previousLogin)}.`);
    info(`  gswap will restore that login when the new one is captured.`);
  }

  if (flags.dryRun) {
    info('');
    info(yellow('Dry run — no sign-in was started and nothing was written.'));
    return null;
  }

  info('');
  const go = await confirm('Open the browser to sign in now?', { default: true });
  if (!go) {
    info('Cancelled.');
    return null;
  }

  const res = ghAuthLoginInteractive(host, { web: true });
  if (res.missing) {
    throw new Error('gh is not installed, so browser sign-in is unavailable.');
  }
  if (!res.ok) {
    // gh prints its own error; restore state and let the user retry.
    restorePrevious({ host, previousLogin, previousHosts, activeProfile });
    throw new Error('Browser sign-in did not complete; nothing was saved.');
  }

  const token = ghToken(host);
  const login = ghCurrentLogin(host);

  if (!token) {
    restorePrevious({ host, previousLogin, previousHosts, activeProfile });
    throw new Error('gh reported success but no token could be read; nothing was saved.');
  }

  if (previousLogin && login && login === previousLogin) {
    warn(`You signed in as ${login}, which is the account you were already using.`);
    const keep = await confirm('Save it as this profile anyway?', { default: false });
    if (!keep) {
      restorePrevious({ host, previousLogin, previousHosts, activeProfile });
      info('Cancelled.');
      return null;
    }
  }

  success(`Captured credentials for ${bold(login || 'the new account')}`);
  restorePrevious({ host, previousLogin, previousHosts, activeProfile });

  return { token, login };
}

/**
 * Put gh back the way we found it. Prefer `gh auth switch` when the build
 * supports it, since that keeps both accounts logged in; otherwise restore
 * the hosts.yml we snapshotted.
 */
function restorePrevious({ host, previousLogin, previousHosts, activeProfile }) {
  if (!previousLogin && !previousHosts) return;

  if (previousLogin && ghSupportsSwitch() && ghSwitch(host, previousLogin)) {
    info(dim(`  Restored gh to ${previousLogin}.`));
    return;
  }

  // Fall back to whichever config we can put back: the live snapshot first,
  // then the active profile's saved copy.
  const fallback =
    previousHosts || (activeProfile ? readProfileHosts(activeProfile) : null);
  if (fallback) {
    writeLiveHosts(fallback);
    const who = previousLogin || readProfile(activeProfile)?.login;
    info(dim(`  Restored your previous gh login${who ? ` (${who})` : ''}.`));
    return;
  }

  warn('Could not automatically restore your previous gh login.');
  if (activeProfile) {
    info(dim(`  Run "gswap use ${activeProfile}" to restore it.`));
  }
}
