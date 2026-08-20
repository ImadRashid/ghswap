import process from 'node:process';
import { writeLiveHosts } from '../lib/ghconfig.js';
import { ghHostsFile } from '../lib/paths.js';
import { applyIdentity, credentialHelpers } from '../lib/git.js';
import { storeCredential } from '../lib/credentials.js';
import {
  getActive,
  listProfiles,
  readProfile,
  readProfileHosts,
  setActive,
} from '../lib/profiles.js';
import { bold, dim, info, select, success, warn, yellow } from '../lib/ui.js';

const HELP = `Usage: ghswap use [name] [--dry-run]

Switch to a saved profile. With no name, shows an interactive picker.

This updates:
  - gh CLI auth        (~/.config/gh/hosts.yml, or the Windows equivalent)
  - git identity       (global user.name / user.email)
  - HTTPS credentials  (via your configured git credential helper)

Options:
  --dry-run   Print exactly what would change, without writing anything.

Switching never deletes credentials: storing a credential overwrites the
entry for that host, and profiles you are not switching to are left alone.
Use "ghswap remove" if you actually want a credential erased.`;

export async function use(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const dryRun = Boolean(flags.dryRun);
  const profiles = listProfiles();
  if (!profiles.length) {
    warn('No profiles saved yet.');
    info(`Add one with: ${bold('ghswap add work')}`);
    return 1;
  }

  const active = getActive();
  let name = argv[0];

  if (!name) {
    name = await select(
      'Switch to which account?',
      profiles.map((p) => {
        const meta = readProfile(p);
        return {
          label: bold(p),
          value: p,
          active: p === active,
          hint: meta?.login ? `${meta.login}@${meta.host}` : '',
        };
      }),
    );
    if (!name) {
      info('Cancelled.');
      return 1;
    }
  }

  const profile = readProfile(name);
  if (!profile) {
    throw new Error(`No profile named "${name}". Run "ghswap list" to see saved profiles.`);
  }

  const host = profile.host || 'github.com';
  const steps = [];

  if (dryRun) {
    info('');
    info(yellow(bold('Dry run — nothing will be written.')));
  }

  // 1. gh CLI auth.
  const hosts = readProfileHosts(name);
  if (hosts) {
    if (dryRun) {
      steps.push(`would write ${ghHostsFile()}`);
      steps.push(`  gh CLI     -> ${profile.login || 'authenticated'} @ ${host}`);
    } else {
      writeLiveHosts(hosts);
      steps.push(`gh CLI     -> ${profile.login || 'authenticated'} @ ${host}`);
    }
  } else {
    warn('This profile has no saved gh config; skipping gh CLI auth.');
  }

  // 2. git identity.
  if (profile.git?.name || profile.git?.email) {
    const label = `${profile.git.name || '(unset)'} <${profile.git.email || '(unset)'}>`;
    if (dryRun) {
      steps.push(`would set global git user.name / user.email`);
      steps.push(`  git config -> ${label}`);
    } else {
      applyIdentity(profile.git);
      steps.push(`git config -> ${label}`);
    }
  }

  // 3. HTTPS credentials.
  //
  // We only ever *store*. `git credential approve` overwrites the existing
  // entry for this host, so there is no need to erase first — and erasing
  // would mean a routine switch could destroy a keychain entry (osxkeychain
  // on macOS, Credential Manager on Windows) that the user still needs.
  // Deletion is reserved for `ghswap remove`, which asks first.
  if (profile.token) {
    const helpers = credentialHelpers();
    if (!helpers.length) {
      warn('No git credential helper is configured, so HTTPS pushes were not updated.');
      info(dim(`  Set one up with: ${suggestHelper()}`));
    } else if (dryRun) {
      steps.push(`would store an HTTPS credential for ${host} via ${helpers.join(', ')}`);
      steps.push(`  username   -> ${profile.login || 'x-access-token'}`);
    } else {
      const stored = storeCredential(host, profile.login || 'x-access-token', profile.token);
      if (stored) {
        steps.push(`HTTPS auth -> stored via ${helpers.join(', ')}`);
      } else {
        warn('Could not store the HTTPS credential; `git push` may still prompt.');
      }
    }
  }

  if (dryRun) {
    info('');
    for (const step of steps) info(`  ${dim(step)}`);
    info('');
    info(dim('Re-run without --dry-run to apply.'));
    return 0;
  }

  setActive(name);

  info('');
  success(`Switched to ${bold(name)}`);
  for (const step of steps) info(`  ${dim(step)}`);
  return 0;
}

function suggestHelper() {
  if (process.platform === 'win32') return 'git config --global credential.helper manager';
  if (process.platform === 'darwin') return 'git config --global credential.helper osxkeychain';
  return 'git config --global credential.helper store';
}
