import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gswapHome } from './paths.js';
import { exists, readJson, writeJson } from './util.js';

/**
 * Update checking.
 *
 * Deliberately a *notifier*, not a silent self-updater. gswap holds GitHub
 * tokens; quietly replacing its own code on a user's machine without them
 * asking is not a trade we should make for them. `gswap upgrade` performs the
 * update, and GSWAP_AUTO_UPDATE=1 opts in to running it automatically.
 *
 * The check must never be the reason a command feels slow or fails, so it is
 * cached for a day, hard-capped at a couple of seconds, and skipped entirely
 * for scripted use.
 */

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 2000;

/**
 * The published package name, read from our own manifest.
 *
 * Never hardcode this. The update check and the upgrade command both resolve
 * a package by name, so a name that drifts from what is actually published
 * means telling users to install *somebody else's* package — the npm name
 * "ghswap" is already owned by an unrelated author. Deriving it from
 * package.json makes that class of mistake impossible.
 */
export function packageName() {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'package.json'), 'utf8'));
    return typeof pkg?.name === 'string' && pkg.name ? pkg.name : null;
  } catch {
    return null;
  }
}

function registryUrl(name) {
  // Scoped names are addressed as @scope%2Fname; the @ itself stays literal.
  return `https://registry.npmjs.org/${name.replace('/', '%2F')}/latest`;
}

function cacheFile() {
  return path.join(gswapHome(), 'update-check.json');
}

/** Parse a semver-ish string. Returns null for anything we can't compare. */
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(v || '').trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || null };
}

/** -1 / 0 / 1, with a prerelease sorting below its own release. */
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
  }
  if (pa.pre && !pb.pre) return -1;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && pb.pre) return pa.pre === pb.pre ? 0 : pa.pre > pb.pre ? 1 : -1;
  return 0;
}

export function isNewer(candidate, current) {
  return compareVersions(candidate, current) > 0;
}

/**
 * Where this copy of gswap was installed from, which decides the upgrade
 * command. Path-based because there is no reliable API for it.
 *
 * The subtle case: a Homebrew-installed *node* puts npm globals under
 * /opt/homebrew/lib/node_modules, which is still an npm install. Only a real
 * brew formula lives under a Cellar directory, so that is what we match.
 */
export function detectInstallMethod(modulePath, platform = process.platform, name = packageName() || 'gswap') {
  const raw = modulePath || fileURLToPath(import.meta.url);
  const p = raw.replace(/\\/g, '/').toLowerCase();
  const spec = `${name}@latest`;

  if (p.includes('/cellar/')) {
    return { manager: 'brew', command: ['brew', 'upgrade', name], runnable: true };
  }
  if (p.includes('/.volta/')) {
    return { manager: 'volta', command: ['volta', 'install', spec], runnable: true };
  }
  if (p.includes('/.bun/')) {
    return { manager: 'bun', command: ['bun', 'add', '-g', spec], runnable: true };
  }
  if (p.includes('/pnpm/')) {
    return { manager: 'pnpm', command: ['pnpm', 'add', '-g', spec], runnable: true };
  }
  if (p.includes('/.yarn/') || p.includes('/yarn/global/')) {
    return { manager: 'yarn', command: ['yarn', 'global', 'upgrade', name], runnable: true };
  }
  // npm's own shim is npm.cmd on Windows, which we cannot spawn without a
  // shell — so there we print the command instead of running it.
  return {
    manager: 'npm',
    command: ['npm', 'install', '-g', spec],
    runnable: platform !== 'win32',
  };
}

/** True when gswap is running from a git checkout rather than an install. */
export function isSourceCheckout(packageRoot) {
  const root = packageRoot || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  return exists(path.join(root, '.git'));
}

/**
 * Whether to run a background check at all. Scripted and non-interactive use
 * gets no network call and no notice — a version banner in piped output is a
 * bug, and CI should never wait on the npm registry.
 */
export function shouldCheck(flags = {}, env = process.env, stream = process.stderr) {
  if (env.GSWAP_NO_UPDATE_CHECK || env.NO_UPDATE_NOTIFIER) return false;
  if (env.CI) return false;
  if (flags.json) return false;
  return Boolean(stream.isTTY);
}

function readCache() {
  const cached = readJson(cacheFile());
  if (!cached || typeof cached.latest !== 'string' || typeof cached.checkedAt !== 'number') {
    return null;
  }
  return cached;
}

function writeCache(latest) {
  try {
    writeJson(cacheFile(), { latest, checkedAt: Date.now() });
  } catch {
    // A cache we cannot persist just means we check again next time.
  }
}

/** Ask the npm registry for the published version, or null on any failure. */
async function fetchLatest() {
  const name = packageName();
  if (!name) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(registryUrl(name), {
      // The abbreviated metadata document is a fraction of the full one.
      headers: { Accept: 'application/vnd.npm.install-v1+json', 'User-Agent': 'gswap' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = await res.json();
    return typeof body?.version === 'string' ? body.version : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Latest published version, from cache when fresh. `force` bypasses the cache
 * for an explicit `gswap upgrade --check`.
 */
export async function latestVersion({ force = false } = {}) {
  if (!force) {
    const cached = readCache();
    if (cached && Date.now() - cached.checkedAt < CACHE_TTL_MS) return cached.latest;
  }
  const latest = await fetchLatest();
  if (latest) writeCache(latest);
  return latest;
}

/**
 * Resolve an available update, or null. Never throws — a failed check is not
 * an error the user needs to hear about.
 */
export async function checkForUpdate(currentVersion, opts = {}) {
  try {
    const latest = await latestVersion(opts);
    if (!latest || !isNewer(latest, currentVersion)) return null;
    return { current: currentVersion, latest };
  } catch {
    return null;
  }
}

/** Discard the cached result so the next check hits the registry. */
export function clearCache() {
  try {
    if (exists(cacheFile())) fs.rmSync(cacheFile());
  } catch {
    // Nothing depends on this succeeding.
  }
}
