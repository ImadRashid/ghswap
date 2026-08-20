import { eraseCredential } from '../lib/credentials.js';
import { clearActive, deleteProfile, getActive, listProfiles, readProfile } from '../lib/profiles.js';
import { bold, confirm, dim, info, select, success, warn } from '../lib/ui.js';

const HELP = `Usage: ghswap remove [name] [--force] [--logout]

Delete a saved profile. This removes ghswap's copy of the token from disk.

By default your OS credential store is left untouched, so removing a profile
cannot break a login you still rely on. Pass --logout to also erase the
stored HTTPS credential for that host from your keychain / Credential
Manager.

Neither form revokes the token on GitHub — do that at
github.com/settings/tokens.`;

export async function remove(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const profiles = listProfiles();
  if (!profiles.length) {
    warn('No profiles to remove.');
    return 1;
  }

  let name = argv[0];
  if (!name) {
    const active = getActive();
    name = await select(
      'Remove which profile?',
      profiles.map((p) => ({ label: p, value: p, active: p === active })),
    );
    if (!name) {
      info('Cancelled.');
      return 1;
    }
  }

  const profile = readProfile(name);
  if (!profile) throw new Error(`No profile named "${name}".`);

  if (!flags.force) {
    const yes = await confirm(`Delete profile "${name}"?`, { default: false });
    if (!yes) {
      info('Cancelled.');
      return 1;
    }
  }

  const wasActive = getActive() === name;
  const host = profile.host || 'github.com';

  // Erasing touches the real OS keychain, so it only happens when explicitly
  // requested — never as a side effect of deleting ghswap's own copy.
  let erased = false;
  if (flags.logout) {
    if (!flags.force) {
      const yes = await confirm(
        `Also erase the stored HTTPS credential for ${host} from your keychain?`,
        { default: false },
      );
      if (yes) erased = eraseCredential(host, profile.login || undefined);
    } else {
      erased = eraseCredential(host, profile.login || undefined);
    }
  }

  if (wasActive) clearActive();
  deleteProfile(name);

  success(`Removed ${bold(name)}`);
  if (erased) {
    info(`  ${dim(`Erased the stored HTTPS credential for ${host}.`)}`);
  } else if (wasActive) {
    warn('That was the active profile, but your keychain was left as-is.');
    info(dim('  Switch to another profile with "ghswap use <name>" to replace it.'));
  }
  info(dim('Revoke the token at https://github.com/settings/tokens if it is no longer needed.'));
  return 0;
}
