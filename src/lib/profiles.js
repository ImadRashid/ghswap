import fs from 'node:fs';
import path from 'node:path';
import { profileDir, profilesDir, stateFile } from './paths.js';
import { ensureDir, exists, isValidProfileName, readJson, writeJson, writePrivate } from './util.js';

const META_FILE = 'profile.json';
const HOSTS_FILE = 'hosts.yml';

export function listProfiles() {
  const dir = profilesDir();
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && isValidProfileName(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
}

export function profileExists(name) {
  return exists(path.join(profileDir(name), META_FILE));
}

export function readProfile(name) {
  const meta = readJson(path.join(profileDir(name), META_FILE));
  if (!meta) return null;
  return { name, ...meta };
}

export function writeProfile(name, meta) {
  const dir = profileDir(name);
  ensureDir(dir);
  const { name: _ignored, ...rest } = meta;
  writeJson(path.join(dir, META_FILE), rest);
}

export function deleteProfile(name) {
  const dir = profileDir(name);
  if (exists(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

/** gh's hosts.yml is stored verbatim per profile so nothing is lost. */
export function readProfileHosts(name) {
  const file = path.join(profileDir(name), HOSTS_FILE);
  if (!exists(file)) return null;
  return fs.readFileSync(file, 'utf8');
}

export function writeProfileHosts(name, content) {
  writePrivate(path.join(profileDir(name), HOSTS_FILE), content);
}

export function hasProfileHosts(name) {
  return exists(path.join(profileDir(name), HOSTS_FILE));
}

/** Which profile is currently applied. */
export function getActive() {
  const state = readJson(stateFile(), {});
  const name = state?.active;
  if (typeof name !== 'string' || !profileExists(name)) return null;
  return name;
}

export function setActive(name) {
  const state = readJson(stateFile(), {}) || {};
  state.active = name;
  writeJson(stateFile(), state);
}

export function clearActive() {
  const state = readJson(stateFile(), {}) || {};
  delete state.active;
  writeJson(stateFile(), state);
}
