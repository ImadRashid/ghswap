import { readLiveHosts, summariseHosts } from '../lib/ghconfig.js';
import { credentialHelpers, readIdentity } from '../lib/git.js';
import { readCredential } from '../lib/credentials.js';
import { getActive, readProfile } from '../lib/profiles.js';
import { ghConfigDir } from '../lib/paths.js';
import { hasCommand, maskToken } from '../lib/util.js';
import { bold, dim, green, info, warn, yellow } from '../lib/ui.js';

const HELP = `Usage: ghswap status [--json]

Show the live state of the machine: which profile ghswap last applied, and
what gh, git and your credential helper actually report right now.`;

export async function status(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const active = getActive();
  const profile = active ? readProfile(active) : null;
  const host = profile?.host || 'github.com';

  const identity = readIdentity();
  const hostsText = readLiveHosts();
  const ghHosts = hostsText ? summariseHosts(hostsText) : [];
  const helpers = credentialHelpers();
  const cred = helpers.length ? readCredential(host) : null;

  if (flags.json) {
    info(
      JSON.stringify(
        {
          activeProfile: active,
          git: identity,
          gh: { configDir: ghConfigDir(), hosts: ghHosts },
          credentialHelpers: helpers,
          storedCredentialUser: cred?.username || null,
        },
        null,
        2,
      ),
    );
    return 0;
  }

  info('');
  info(bold('Active profile'));
  info(`  ${active ? green(active) : yellow('none')}`);

  info('');
  info(bold('git identity'));
  info(`  name   ${identity.name || dim('(unset)')}`);
  info(`  email  ${identity.email || dim('(unset)')}`);

  info('');
  info(bold('gh CLI'));
  if (!hasCommand('gh')) {
    info(`  ${dim('gh is not installed — profiles still manage git and HTTPS credentials.')}`);
  } else if (!ghHosts.length) {
    info(`  ${yellow('not authenticated')} ${dim(`(${ghConfigDir()})`)}`);
  } else {
    for (const h of ghHosts) {
      info(`  ${h.host}  ${h.user || dim('(unknown user)')}  ${h.hasToken ? green('token present') : yellow('no token')}`);
    }
  }

  info('');
  info(bold('HTTPS credentials'));
  if (!helpers.length) {
    info(`  ${yellow('no credential helper configured')}`);
  } else {
    info(`  helper ${helpers.join(', ')}`);
    if (cred) {
      info(`  ${host}  ${cred.username || dim('(no username)')}  ${dim(maskToken(cred.password))}`);
    } else {
      info(`  ${host}  ${dim('nothing stored')}`);
    }
  }

  // Surface drift: the most common confusing state is a profile applied but
  // something changed underneath it (gh auth logout, manual git config edit).
  const warnings = [];
  if (profile) {
    const ghUser = ghHosts.find((h) => h.host === host)?.user;
    if (profile.login && ghUser && ghUser !== profile.login) {
      warnings.push(`gh is authenticated as "${ghUser}" but the active profile is "${profile.login}".`);
    }
    if (profile.git?.email && identity.email && profile.git.email !== identity.email) {
      warnings.push(`git user.email is "${identity.email}" but the profile expects "${profile.git.email}".`);
    }
    if (cred?.username && profile.login && cred.username !== profile.login) {
      warnings.push(`Stored HTTPS credential is for "${cred.username}" but the profile is "${profile.login}".`);
    }
  }

  if (warnings.length) {
    info('');
    for (const w of warnings) warn(w);
    info(dim(`  Re-apply with: ghswap use ${active}`));
  }

  info('');
  return 0;
}
