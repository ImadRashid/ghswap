import { verifyToken } from '../lib/github.js';
import { readIdentity } from '../lib/git.js';
import { profileExists, writeProfile, writeProfileHosts } from '../lib/profiles.js';
import { isValidProfileName, maskToken } from '../lib/util.js';
import { ask, askSecret, bold, confirm, dim, info, success, warn } from '../lib/ui.js';

const HELP = `Usage: ghswap add [name] [options]

Save a GitHub account as a profile.

Options:
  --host <host>      GitHub host (default: github.com)
  --token <token>    Personal access token (prompted if omitted)
  --name <name>      git user.name for this profile
  --email <email>    git user.email for this profile
  --no-verify        Skip contacting the GitHub API to validate the token
  -h, --help         Show this help

The token is read interactively (hidden) when --token is not passed, so it
does not end up in your shell history.`;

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

  let token = flags.token;
  if (!token) {
    info('');
    info(bold(`Create a token at ${dim(`https://${host === 'github.com' ? 'github.com' : host}/settings/tokens`)}`));
    info(dim('Classic token scopes for full CLI use: repo, read:org, gist, workflow'));
    token = await askSecret('Paste your personal access token');
  }
  if (!token) throw new Error('No token provided.');

  let login = null;
  let apiEmail = null;
  let apiName = null;

  if (flags.verify === false) {
    warn('Skipping token verification (--no-verify).');
  } else {
    info(dim('Verifying token with GitHub...'));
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
      success(`Token belongs to ${bold(login)}${result.scopes.length ? dim(` (scopes: ${result.scopes.join(', ')})`) : ''}`);
      if (!result.scopes.length) {
        warn('No scopes reported. Fine-grained tokens are fine, but classic tokens need at least "repo".');
      }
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
  });

  // Seed a gh hosts.yml so `gh` works immediately after `ghswap use`.
  writeProfileHosts(name, buildHostsYml(host, login, token));

  info('');
  success(`Saved profile ${bold(name)}`);
  info(`  host   ${host}`);
  if (login) info(`  login  ${login}`);
  if (gitName) info(`  name   ${gitName}`);
  if (gitEmail) info(`  email  ${gitEmail}`);
  info(`  token  ${maskToken(token)}`);
  info('');
  info(`Switch to it with: ${bold(`ghswap use ${name}`)}`);
  return 0;
}

/** Build a hosts.yml in the layout gh itself writes. */
export function buildHostsYml(host, login, token) {
  const user = login || 'x-access-token';
  return [
    `${host}:`,
    `    users:`,
    `        ${user}:`,
    `            oauth_token: ${token}`,
    `    oauth_token: ${token}`,
    `    user: ${user}`,
    `    git_protocol: https`,
    '',
  ].join('\n');
}
