import {
  expectedManager,
  formatCommand,
  manualInstallUrl,
  pickInstaller,
  runInstaller,
} from '../lib/ghinstall.js';
import { ghVersion } from '../lib/gh.js';
import { hasCommand } from '../lib/util.js';
import { bold, confirm, dim, info, success, warn } from '../lib/ui.js';

const HELP = `Usage: gswap install-gh [--yes] [--dry-run]

Install the GitHub CLI (gh), which gswap uses for browser sign-in and for
importing an existing login.

gh is optional: without it gswap still manages your git identity and HTTPS
credentials, but you have to create personal access tokens by hand.

This is never run automatically. Installing another program is an explicit
act, so it is an explicit command.

Options:
  --yes       Skip the confirmation prompt
  --dry-run   Print the command that would run, without running it`;

export async function installGh(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  if (hasCommand('gh')) {
    const v = ghVersion();
    success(`gh is already installed${v ? ` ${dim(`(v${v})`)}` : ''}`);
    info(dim('  Nothing to do. Run "gswap import <name>" to capture your current login.'));
    return 0;
  }

  const installer = pickInstaller();

  if (!installer) {
    warn(`No supported package manager was found (looked for ${expectedManager()}).`);
    info('');
    info(`Install gh manually from ${bold(manualInstallUrl())}`);
    info(dim('  Then run "gswap install-gh" again to confirm it worked.'));
    return 1;
  }

  const command = formatCommand(installer);

  // Anything needing elevation, or shipped as a shim we would have to spawn
  // through a shell, is printed rather than run. Handing the user an exact
  // command is honest; silently invoking sudo on their behalf is not.
  if (!installer.runnable) {
    info('');
    info(`Install gh with ${bold(installer.manager)}:`);
    info('');
    info(`  ${bold(command)}`);
    info('');
    info(dim('  gswap does not run this for you because it needs elevated'));
    info(dim('  privileges. Run it yourself, then re-run "gswap install-gh".'));
    return 1;
  }

  if (flags.dryRun) {
    info('');
    info(dim(`Dry run — would run: ${command}`));
    return 0;
  }

  info('');
  info(`gh can be installed with ${bold(installer.manager)}:`);
  info(`  ${dim(command)}`);
  info('');

  if (!flags.yes) {
    const go = await confirm('Run that now?', { default: true });
    if (!go) {
      info('Cancelled.');
      info(dim(`  Run it yourself any time: ${command}`));
      return 1;
    }
  }

  info('');
  const res = runInstaller(installer);
  if (res.missing) {
    throw new Error(`${installer.manager} disappeared from PATH; nothing was installed.`);
  }
  if (!res.ok) {
    // The installer printed its own diagnostics; don't paper over them.
    throw new Error(`${installer.manager} exited with code ${res.code}; gh was not installed.`);
  }

  info('');
  if (!hasCommand('gh')) {
    warn('The installer finished, but gh is still not on PATH.');
    info(dim('  Open a new terminal so PATH is re-read, then run "gswap doctor".'));
    return 1;
  }

  const v = ghVersion();
  success(`Installed gh${v ? ` ${dim(`v${v}`)}` : ''}`);
  info('');
  info(`Now capture your current login with: ${bold('gswap import <name>')}`);
  return 0;
}
