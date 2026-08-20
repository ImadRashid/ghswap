import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

export const isWindows = process.platform === 'win32';
export const isMac = process.platform === 'darwin';

/**
 * Root ghswap data directory. Overridable via GHSWAP_HOME for testing and
 * for users who keep dotfiles in a non-standard location.
 */
export function ghswapHome() {
  if (process.env.GHSWAP_HOME) return path.resolve(process.env.GHSWAP_HOME);
  return path.join(os.homedir(), '.ghswap');
}

export function profilesDir() {
  return path.join(ghswapHome(), 'profiles');
}

export function profileDir(name) {
  return path.join(profilesDir(), name);
}

export function stateFile() {
  return path.join(ghswapHome(), 'state.json');
}

/**
 * Location of gh's config dir, mirroring gh's own resolution order:
 * GH_CONFIG_DIR, then XDG_CONFIG_HOME/gh, then the platform default.
 * gh on Windows uses AppData\Roaming\GitHub CLI.
 */
export function ghConfigDir() {
  if (process.env.GH_CONFIG_DIR) return path.resolve(process.env.GH_CONFIG_DIR);
  if (process.env.XDG_CONFIG_HOME) {
    return path.join(path.resolve(process.env.XDG_CONFIG_HOME), 'gh');
  }
  if (isWindows) {
    const appData = process.env.AppData || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'GitHub CLI');
  }
  return path.join(os.homedir(), '.config', 'gh');
}

export function ghHostsFile() {
  return path.join(ghConfigDir(), 'hosts.yml');
}
