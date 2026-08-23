import { spawnSync } from 'node:child_process';
import process from 'node:process';
import {
  checkForUpdate,
  clearCache,
  detectInstallMethod,
  isSourceCheckout,
  latestVersion,
} from '../lib/update.js';
import { bold, confirm, cyan, dim, info, success, warn } from '../lib/ui.js';

const HELP = `Usage: gswap upgrade [--check] [--yes]

Update gswap to the latest published version.

gswap checks for updates once a day and prints a one-line notice when one is
available. It does not update itself silently: this tool holds your GitHub
tokens, so new code runs against your credentials only when you say so.

Set GSWAP_AUTO_UPDATE=1 to have that notice run the upgrade for you instead.
Set GSWAP_NO_UPDATE_CHECK=1 to turn the check off entirely.

Options:
  --check   Report whether an update exists, without installing it
  --yes     Skip the confirmation prompt`;

export async function upgrade(argv, flags, { currentVersion } = {}) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const current = currentVersion || '0.0.0';

  // An explicit upgrade should never be answered from a day-old cache.
  info(dim('Checking for updates...'));
  const latest = await latestVersion({ force: true });

  if (!latest) {
    // A 404 and a dead network are indistinguishable by the time we get here,
    // so say what we actually know rather than blaming the connection.
    warn('Could not determine the latest published version of gswap.');
    info(dim('  The registry may be unreachable, or gswap may not be published yet.'));
    return 1;
  }

  const update = await checkForUpdate(current);
  if (!update) {
    success(`gswap ${bold(current)} is up to date ${dim(`(latest: ${latest})`)}`);
    return 0;
  }

  info('');
  info(`Update available: ${dim(update.current)} -> ${cyan(bold(update.latest))}`);

  if (flags.check) {
    info('');
    info(`Install it with: ${bold('gswap upgrade')}`);
    return 0;
  }

  // Running from a checkout means `npm install -g` would shadow the source
  // being worked on. That is never what a contributor wants.
  if (isSourceCheckout()) {
    info('');
    warn('gswap is running from a git checkout, not an installed copy.');
    info(dim('  Update it with "git pull" instead.'));
    return 1;
  }

  const method = detectInstallMethod(process.argv[1]);
  const command = method.command.join(' ');

  info('');
  info(`Detected install method: ${bold(method.manager)}`);
  info(`  ${dim(command)}`);

  if (!method.runnable) {
    info('');
    info(dim('  gswap cannot run this for you on this platform, because npm'));
    info(dim('  ships as a .cmd shim that needs a shell. Run it yourself:'));
    info('');
    info(`  ${bold(command)}`);
    return 1;
  }

  if (!flags.yes) {
    info('');
    const go = await confirm('Run that now?', { default: true });
    if (!go) {
      info('Cancelled.');
      info(dim(`  Run it yourself any time: ${command}`));
      return 1;
    }
  }

  info('');
  const [cmd, ...args] = method.command;
  const res = spawnSync(cmd, args, { stdio: 'inherit', shell: false });

  if (res.error?.code === 'ENOENT') {
    throw new Error(`${method.manager} is not on PATH; run "${command}" yourself.`);
  }
  if (res.status !== 0) {
    throw new Error(`${method.manager} exited with code ${res.status}; gswap was not updated.`);
  }

  // The cached "latest" is now stale in the other direction — drop it so the
  // next run doesn't re-announce an update we just applied.
  clearCache();

  info('');
  success(`Updated gswap to ${bold(update.latest)}`);
  info(dim('  Your profiles and active selection are untouched.'));
  return 0;
}
