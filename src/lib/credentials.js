import process from 'node:process';
import { run } from './util.js';
import { credentialHelpers } from './git.js';

/**
 * HTTPS credentials are managed through `git credential`, not by editing
 * ~/.git-credentials or poking the OS keychain directly. That way whatever
 * helper the user actually has configured does the work:
 *
 *   Windows  -> manager / wincred  (Windows Credential Manager)
 *   macOS    -> osxkeychain        (login Keychain)
 *   Linux    -> libsecret / store
 *
 * This is the single most portable seam available, and it means we never have
 * to reimplement a credential store per platform.
 */

function credentialInput(host, { username, password } = {}) {
  const lines = [`protocol=https`, `host=${host}`];
  if (username) lines.push(`username=${username}`);
  if (password) lines.push(`password=${password}`);
  // git's credential protocol terminates on a blank line.
  return lines.join('\n') + '\n\n';
}

/** Parse the key=value block `git credential fill` writes to stdout. */
function parseCredentialOutput(stdout) {
  const out = {};
  for (const line of stdout.split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx > 0) out[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return out;
}

export function hasHelper() {
  return credentialHelpers().length > 0;
}

/**
 * Read the stored credential for a host, if any.
 *
 * We use `git credential fill` but must not let it fall back to prompting the
 * user when nothing is stored. Setting GIT_TERMINAL_PROMPT=0 and detaching
 * stdin-after-input makes a cache miss fail fast instead of hanging.
 */
export function readCredential(host) {
  const res = run('git', ['credential', 'fill'], {
    input: credentialInput(host),
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: 'echo',
      SSH_ASKPASS: 'echo',
      DISPLAY: '',
    },
  });
  if (!res.ok) return null;
  const parsed = parseCredentialOutput(res.stdout);
  if (!parsed.password) return null;
  return { username: parsed.username || null, password: parsed.password };
}

/** Store a credential for a host via the configured helper. */
export function storeCredential(host, username, password) {
  const res = run('git', ['credential', 'approve'], {
    input: credentialInput(host, { username, password }),
  });
  return res.ok;
}

/** Remove any stored credential for a host. */
export function eraseCredential(host, username) {
  const res = run('git', ['credential', 'reject'], {
    input: credentialInput(host, username ? { username } : {}),
  });
  return res.ok;
}
