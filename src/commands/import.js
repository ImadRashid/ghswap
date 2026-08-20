import { parseHosts, readLiveHosts, summariseHosts } from '../lib/ghconfig.js';
import { readIdentity } from '../lib/git.js';
import { verifyToken } from '../lib/github.js';
import { profileExists, writeProfile, writeProfileHosts } from '../lib/profiles.js';
import { isValidProfileName } from '../lib/util.js';
import { ask, bold, confirm, dim, info, success, warn } from '../lib/ui.js';

const HELP = `Usage: ghswap import [name] [--host <host>]

Capture the account you are ALREADY logged into as a new profile, reading
your existing gh CLI auth and git identity. Run this first so you don't lose
access to your current account before adding a second one.`;

export async function importCmd(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const hostsText = readLiveHosts();
  if (!hostsText) {
    throw new Error(
      'No gh CLI auth found to import. Log in with `gh auth login` first, or use `ghswap add` to enter a token manually.',
    );
  }

  const parsed = parseHosts(hostsText);
  const summary = summariseHosts(hostsText);
  const host = flags.host || summary[0]?.host || 'github.com';
  const hostCfg = parsed[host];
  if (!hostCfg) throw new Error(`No gh auth found for host "${host}".`);

  const login = typeof hostCfg.user === 'string' ? hostCfg.user : summary[0]?.user || null;
  const token =
    (typeof hostCfg.oauth_token === 'string' && hostCfg.oauth_token) ||
    (login && hostCfg.users?.[login]?.oauth_token) ||
    null;

  if (!token) {
    throw new Error(
      `Found gh config for ${host} but no token in it. gh may be storing the token in your OS keyring; use \`ghswap add\` with a personal access token instead.`,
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
    info(dim('Verifying the existing token...'));
    const res = await verifyToken(token, host);
    if (res.ok) {
      verifiedLogin = res.login;
      success(`Token belongs to ${bold(res.login)}`);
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
  // Preserve the original file byte-for-byte so nothing in gh's config is lost.
  writeProfileHosts(name, hostsText);

  info('');
  success(`Imported current account as ${bold(name)}`);
  if (verifiedLogin) info(`  login  ${verifiedLogin}`);
  if (identity.name) info(`  name   ${identity.name}`);
  if (identity.email) info(`  email  ${identity.email}`);
  info('');
  info(`Now add your other account with: ${bold('ghswap add <name>')}`);
  return 0;
}
