import { getActive, listProfiles, readProfile } from '../lib/profiles.js';
import { bold, dim, green, info, table, warn } from '../lib/ui.js';

const HELP = `Usage: ghswap list [--json]

List saved profiles. The active one is marked with *.`;

export async function list(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const profiles = listProfiles();
  const active = getActive();

  if (flags.json) {
    const out = profiles.map((name) => {
      const meta = readProfile(name) || {};
      return {
        name,
        host: meta.host || 'github.com',
        login: meta.login || null,
        gitName: meta.git?.name || null,
        gitEmail: meta.git?.email || null,
        active: name === active,
      };
    });
    info(JSON.stringify(out, null, 2));
    return 0;
  }

  if (!profiles.length) {
    warn('No profiles saved yet.');
    info(`Add one with: ${bold('ghswap add work')}`);
    return 0;
  }

  const rows = [[dim('  '), dim('PROFILE'), dim('ACCOUNT'), dim('HOST'), dim('GIT EMAIL')]];
  for (const name of profiles) {
    const meta = readProfile(name) || {};
    const isActive = name === active;
    rows.push([
      isActive ? green('*') : ' ',
      isActive ? green(bold(name)) : name,
      meta.login || dim('-'),
      meta.host || 'github.com',
      meta.git?.email || dim('-'),
    ]);
  }
  info('');
  table(rows);
  info('');
  return 0;
}
