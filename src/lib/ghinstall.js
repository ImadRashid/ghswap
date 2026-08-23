import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { hasCommand } from './util.js';
import { isMac, isWindows } from './paths.js';

/**
 * Bootstrapping the gh CLI.
 *
 * This is the one place gswap knowingly reaches for platform-specific
 * tooling (design rule 5 keeps the *core* switch portable; installing another
 * program cannot be). Two constraints keep it honest:
 *
 *   1. It only ever runs from an explicit `gswap install-gh`, never from a
 *      postinstall hook. A global npm install must not escalate privileges or
 *      reach the network on its own.
 *   2. We only auto-run installers that need no elevation and are real
 *      executables. Anything requiring sudo/admin, or shipped as a .cmd/.ps1
 *      shim we would have to spawn through a shell, is printed for the user
 *      to run themselves.
 *
 * Every command below is a fixed literal — no user input is interpolated, so
 * there is nothing here that could be turned into shell syntax.
 */

const MANUAL_URL = 'https://github.com/cli/cli#installation';

/**
 * Candidate installers for this platform, best first. `runnable: false` means
 * we print the command rather than executing it.
 */
function candidates(platform = process.platform) {
  if (platform === 'win32') {
    return [
      // winget ships with Windows 10 1809+ as a real .exe and needs no admin
      // for a user-scope install.
      {
        manager: 'winget',
        probe: 'winget',
        runnable: true,
        command: [
          'winget',
          'install',
          '--id',
          'GitHub.cli',
          '-e',
          '--source',
          'winget',
          '--accept-source-agreements',
          '--accept-package-agreements',
        ],
      },
      // scoop is a PowerShell function / .cmd shim; spawning it without a
      // shell fails, and we will not enable one. Print it instead.
      { manager: 'scoop', probe: 'scoop', runnable: false, command: ['scoop', 'install', 'gh'] },
      { manager: 'choco', probe: 'choco', runnable: false, command: ['choco', 'install', 'gh', '-y'] },
    ];
  }

  if (platform === 'darwin') {
    return [
      { manager: 'brew', probe: 'brew', runnable: true, command: ['brew', 'install', 'gh'] },
      { manager: 'port', probe: 'port', runnable: false, command: ['sudo', 'port', 'install', 'gh'] },
    ];
  }

  return [
    // Linuxbrew, when present, is the only one here that needs no root.
    { manager: 'brew', probe: 'brew', runnable: true, command: ['brew', 'install', 'gh'] },
    { manager: 'apt', probe: 'apt-get', runnable: false, command: ['sudo', 'apt', 'install', 'gh'] },
    { manager: 'dnf', probe: 'dnf', runnable: false, command: ['sudo', 'dnf', 'install', 'gh'] },
    { manager: 'pacman', probe: 'pacman', runnable: false, command: ['sudo', 'pacman', '-S', 'github-cli'] },
    { manager: 'zypper', probe: 'zypper', runnable: false, command: ['sudo', 'zypper', 'install', 'gh'] },
    { manager: 'apk', probe: 'apk', runnable: false, command: ['sudo', 'apk', 'add', 'github-cli'] },
    { manager: 'snap', probe: 'snap', runnable: false, command: ['sudo', 'snap', 'install', 'gh'] },
  ];
}

/**
 * Pick the installer to use. Exported with an injectable probe so the
 * selection logic is testable without touching the real PATH.
 */
export function pickInstaller(platform = process.platform, probe = hasCommand) {
  for (const c of candidates(platform)) {
    if (probe(c.probe)) return c;
  }
  return null;
}

/** The command string we show the user, ready to paste. */
export function formatCommand(installer) {
  return installer.command.join(' ');
}

export function manualInstallUrl() {
  return MANUAL_URL;
}

/** Human name for the platform's expected package manager, for empty-case help. */
export function expectedManager(platform = process.platform) {
  if (platform === 'win32') return 'winget';
  if (platform === 'darwin') return 'Homebrew';
  return 'your distribution package manager';
}

/**
 * Run an installer with inherited stdio so the user sees its real progress and
 * can answer any prompts it raises. Never invoked for `runnable: false`.
 */
export function runInstaller(installer) {
  if (!installer.runnable) {
    throw new Error(`${installer.manager} must be run manually: ${formatCommand(installer)}`);
  }
  const [cmd, ...args] = installer.command;
  const res = spawnSync(cmd, args, { stdio: 'inherit', shell: false });
  if (res.error?.code === 'ENOENT') return { ok: false, missing: true };
  return { ok: res.status === 0, code: res.status };
}

export { isMac, isWindows };
