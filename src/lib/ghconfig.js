import fs from 'node:fs';
import { ghHostsFile } from './paths.js';
import { exists, writePrivate } from './util.js';

/**
 * gh stores hosts.yml as a small, predictable two-level YAML document:
 *
 *   github.com:
 *       users:
 *           alice:
 *               oauth_token: gho_xxx
 *       oauth_token: gho_xxx
 *       user: alice
 *       git_protocol: https
 *
 * We deliberately do NOT take a YAML dependency. Instead we copy the file
 * verbatim when saving/restoring (so unknown keys and formatting survive) and
 * only parse it read-only, to display which user a profile belongs to. A
 * lossy round-trip through a YAML serialiser is the one thing that could
 * corrupt a user's real gh auth, so we never write parsed output back.
 */

const INDENT_RE = /^(\s*)([^\s:][^:]*):\s*(.*)$/;

export function parseHosts(text) {
  const hosts = {};
  if (!text) return hosts;

  const lines = text.split(/\r?\n/);
  const stack = [{ indent: -1, node: hosts }];

  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const m = INDENT_RE.exec(raw);
    if (!m) continue;
    const [, pad, key, value] = m;
    const indent = pad.length;

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].node;

    if (value === '') {
      const node = {};
      parent[key.trim()] = node;
      stack.push({ indent, node });
    } else {
      parent[key.trim()] = stripQuotes(value.trim());
    }
  }
  return hosts;
}

function stripQuotes(v) {
  if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) {
    return v.slice(1, -1);
  }
  return v;
}

/** Summarise a hosts.yml for display: which user/host, and is a token present. */
export function summariseHosts(text) {
  const parsed = parseHosts(text);
  const out = [];
  for (const [host, cfg] of Object.entries(parsed)) {
    if (!cfg || typeof cfg !== 'object') continue;
    const users = cfg.users && typeof cfg.users === 'object' ? Object.keys(cfg.users) : [];
    const user = typeof cfg.user === 'string' ? cfg.user : users[0];
    const hasToken =
      typeof cfg.oauth_token === 'string' ||
      users.some((u) => cfg.users[u] && typeof cfg.users[u].oauth_token === 'string');
    out.push({ host, user: user || null, hasToken });
  }
  return out;
}

export function readLiveHosts() {
  const file = ghHostsFile();
  if (!exists(file)) return null;
  return fs.readFileSync(file, 'utf8');
}

export function writeLiveHosts(content) {
  writePrivate(ghHostsFile(), content);
}

export function clearLiveHosts() {
  const file = ghHostsFile();
  if (exists(file)) fs.rmSync(file);
}
