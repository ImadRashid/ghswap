import { readLiveHosts, summariseHosts } from '../lib/ghconfig.js';
import { ghAccounts, ghCurrentLogin, ghInstalled, ghToken } from '../lib/gh.js';
import { readIdentity } from '../lib/git.js';
import { verifyToken } from '../lib/github.js';
import { buildHostsYml } from '../lib/hosts.js';
import { profileExists, writeProfile, writeProfileHosts } from '../lib/profiles.js';
import { isValidProfileName } from '../lib/util.js';
import { ask, bold, confirm, dim, info, success, warn } from '../lib/ui.js';

const HELP = `Usage: ghswap import [name] [--host <host>]

Capture the account you are ALREADY signed into as a profile, reading your
existing gh CLI login and git identity. No token to create — it reuses the
credential gh already holds.

Run this first, so your current account is saved before you add a second one.`;

export async function importCmd(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const host = flags.host || 'github.com';

  if (!ghInstalled()) {
    throw new Error(
      'gh is not installed, so there is no existing login to import.\n' +
        'Install it from https://cli.github.com, or run "ghswap add <name>" to save an account manually.',
    );
  }

  // Read the token through gh itself rather than parsing hosts.yml: gh may
  // keep it in the OS keyring, in which case hosts.yml contains no token.
  const token = ghToken(host);
  if (!token) {
    throw new Error(
      `gh is not signed in to ${host}.\n` +
        `Sign in with "gh auth login", then run this again.`,
    );
  }

  const login = ghCurrentLogin(host);
  const others = ghAccounts(host).filter((a) => a && a !== login);
  if (others.length) {
    info(
      dim(
        `gh also knows these accounts on ${host}: ${others.join(', ')}. ` +
          `This imports the active one (${login || 'unknown'}).`,
      ),
    );
  }

  let name = argv[0];
  if (!name) {
    name = await ask('Name this profile', { default: login || 'default' });
  }
  if (!isValidProfileName(name)) {
    throw new Error(`Invalid profile name "${name}".`);
  }
  if (profileExists(name)) {
    const yes = await confirm(`Profile "${name}" exists. Overwrite?`);
    if (!yes) {
      info('Cancelled.');
      return 1;
    }
  }

  let verifiedLogin = login;
  if (flags.verify !== false) {
    info(dim('Verifying the existing login...'));
    const res = await verifyToken(token, host);
    if (res.ok) {
      verifiedLogin = res.login;
      success(`Signed in as ${bold(res.login)}`);
    } else {
      warn(res.reason);
    }
  }

  const identity = readIdentity();
  writeProfile(name, {
    host,
    login: verifiedLogin,
    git: { name: identity.name, email: identity.email },
    token,
    createdAt: new Date().toISOString(),
    importedFrom: 'gh',
  });

  // Prefer gh's own hosts.yml verbatim so nothing in it is lost. When gh uses
  // the keyring that file has no token in it, so fall back to a generated one
  // that will actually authenticate after a switch.
  const liveHosts = readLiveHosts();
  const liveHasToken = liveHosts
    ? summariseHosts(liveHosts).some((h) => h.host === host && h.hasToken)
    : false;
  writeProfileHosts(
    name,
    liveHasToken ? liveHosts : buildHostsYml(host, verifiedLogin, token),
  );

  info('');
  success(`Imported your current account as ${bold(name)}`);
  if (verifiedLogin) info(`  login  ${verifiedLogin}`);
  if (identity.name) info(`  name   ${identity.name}`);
  if (identity.email) info(`  email  ${identity.email}`);
  info('');
  info(`Now add your other account with: ${bold('ghswap add <name> --login')}`);
  return 0;
}
