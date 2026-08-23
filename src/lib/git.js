import { run } from './util.js';

/** Read a global git config value, or null when unset. */
export function getGlobal(key) {
  const res = run('git', ['config', '--global', '--get', key]);
  if (!res.ok || !res.stdout) return null;
  return res.stdout;
}

export function setGlobal(key, value) {
  return run('git', ['config', '--global', key, value]);
}

export function unsetGlobal(key) {
  // Exit code 5 means "key was not set" — not an error for our purposes.
  const res = run('git', ['config', '--global', '--unset', key]);
  return res.ok || res.code === 5;
}

export function readIdentity() {
  return {
    name: getGlobal('user.name'),
    email: getGlobal('user.email'),
  };
}

export function applyIdentity(identity) {
  if (!identity) return;
  if (identity.name) setGlobal('user.name', identity.name);
  if (identity.email) setGlobal('user.email', identity.email);
}

/**
 * Which credential helper git will use for HTTPS. Multiple helpers can be
 * configured; git tries them in order, so we return the whole list.
 *
 * Deliberately *merged* scope — no --global. The question here is "what will
 * git actually do at push time", and helpers are very often configured at
 * system scope: Git for Windows' installer writes credential.helper=manager
 * into C:\Program Files\Git\etc\gitconfig, and Xcode's bundled gitconfig sets
 * osxkeychain the same way. Reading only --global misses those, so `use`
 * decides there is no helper and silently skips storing the credential —
 * leaving the user pushing as the previous account. Writing identity stays
 * --global; only this read is merged.
 */
export function credentialHelpers() {
  const res = run('git', ['config', '--get-all', 'credential.helper']);
  if (!res.ok || !res.stdout) return [];
  return res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}
