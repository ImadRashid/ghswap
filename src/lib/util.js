import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Names we are willing to create directories for. */
const PROFILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function isValidProfileName(name) {
  if (typeof name !== 'string' || !PROFILE_NAME_RE.test(name)) return false;
  // Reserved device names would create unusable paths on Windows.
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  return !reserved.test(name);
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  writePrivate(file, JSON.stringify(value, null, 2) + '\n');
}

/**
 * Write a file that may hold a token. We create it with 0600 up front rather
 * than writing then chmod-ing, so the content is never briefly world-readable.
 * On Windows mode bits are ignored; ACL inheritance from the user profile
 * directory is what protects the file there.
 */
export function writePrivate(file, content) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, content);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

export function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Run a command and capture output. Never uses a shell, so profile names and
 * tokens can't be interpreted as shell syntax.
 */
export function run(cmd, args, opts = {}) {
  let res;
  try {
    res = spawnSync(cmd, args, {
      encoding: 'utf8',
      shell: false,
      ...opts,
    });
  } catch (err) {
    // Node refuses to spawn .bat/.cmd shims without a shell, and we will not
    // enable one (see the comment above). Several Windows package-manager
    // front-ends ship as exactly that, so treat the refusal as "not usable"
    // rather than letting it crash the CLI.
    return {
      ok: false,
      code: null,
      stdout: '',
      stderr: String(err?.message || err),
      missing: true,
    };
  }
  return {
    ok: res.status === 0,
    code: res.status,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
    missing: res.error?.code === 'ENOENT',
  };
}

export function hasCommand(cmd) {
  // `--version` is universally cheap and side-effect free for git/gh.
  return !run(cmd, ['--version']).missing;
}

export function maskToken(token) {
  if (!token || typeof token !== 'string') return '(none)';
  if (token.length <= 8) return '*'.repeat(token.length);
  return `${token.slice(0, 4)}${'*'.repeat(Math.max(4, token.length - 8))}${token.slice(-4)}`;
}
