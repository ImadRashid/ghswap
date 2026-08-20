import { spawnSync } from 'node:child_process';
import { hasCommand, run } from './util.js';

/**
 * Wrappers around the `gh` CLI.
 *
 * Tokens are read with `gh auth token` rather than by parsing hosts.yml,
 * because gh can store credentials in the OS keyring instead of that file.
 * On a keyring-backed install hosts.yml holds no oauth_token at all, so
 * parsing it would wrongly report "no token found".
 */

export function ghInstalled() {
  return hasCommand('gh');
}

/** The token gh currently holds for a host, or null. */
export function ghToken(host = 'github.com') {
  const res = run('gh', ['auth', 'token', '--hostname', host]);
  if (!res.ok || !res.stdout) return null;
  const token = res.stdout.trim();
  return token || null;
}

/** The login gh is currently authenticated as, or null. */
export function ghCurrentLogin(host = 'github.com') {
  // `gh api user` is authoritative; `auth status` output format shifts between
  // versions and is meant for humans.
  const res = run('gh', ['api', 'user', '--hostname', host, '--jq', '.login']);
  if (!res.ok || !res.stdout) return null;
  return res.stdout.trim() || null;
}

/** Every account gh knows about for a host, active one first. */
export function ghAccounts(host = 'github.com') {
  const res = run('gh', ['auth', 'status', '--hostname', host]);
  if (!res.ok) return [];
  const accounts = [];
  // Matches both "Logged in to github.com account NAME" (gh >= 2.40) and the
  // older "Logged in to github.com as NAME".
  const re = /Logged in to \S+ (?:account |as )([A-Za-z0-9-]+)/g;
  let m;
  while ((m = re.exec(res.stderr + '\n' + res.stdout)) !== null) {
    if (!accounts.includes(m[1])) accounts.push(m[1]);
  }
  return accounts;
}

/**
 * Run `gh auth login` interactively so the user authenticates in a browser.
 *
 * This inherits stdio: gh prints a one-time code and opens the browser, and
 * the user interacts with gh directly. We deliberately do not try to scrape
 * or drive that flow.
 */
export function ghAuthLoginInteractive(host = 'github.com', { web = true } = {}) {
  const args = ['auth', 'login', '--hostname', host, '--git-protocol', 'https'];
  if (web) args.push('--web');
  const res = spawnSync('gh', args, { stdio: 'inherit', shell: false });
  if (res.error?.code === 'ENOENT') {
    return { ok: false, missing: true };
  }
  return { ok: res.status === 0, code: res.status };
}

/** Switch gh's active account, for hosts with several logged in. */
export function ghSwitch(host = 'github.com', login) {
  const args = ['auth', 'switch', '--hostname', host];
  if (login) args.push('--user', login);
  const res = run('gh', args);
  return res.ok;
}

/** True when this gh build supports multi-account `auth switch`. */
export function ghSupportsSwitch() {
  const res = run('gh', ['auth', 'switch', '--help']);
  return res.ok;
}

export function ghVersion() {
  const res = run('gh', ['--version']);
  if (!res.ok) return null;
  const m = /gh version (\d+\.\d+\.\d+)/.exec(res.stdout);
  return m ? m[1] : null;
}
