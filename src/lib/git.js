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
 */
export function credentialHelpers() {
  const res = run('git', ['config', '--global', '--get-all', 'credential.helper']);
  if (!res.ok || !res.stdout) return [];
  return res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}
