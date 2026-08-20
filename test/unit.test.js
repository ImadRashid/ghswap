import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHosts, summariseHosts } from '../src/lib/ghconfig.js';
import { parseArgs } from '../src/cli.js';
import { isValidProfileName, maskToken } from '../src/lib/util.js';
import { buildHostsYml } from '../src/lib/hosts.js';

const SAMPLE = `github.com:
    users:
        alice:
            oauth_token: gho_AAAA1111
        bob:
            oauth_token: gho_BBBB2222
    oauth_token: gho_AAAA1111
    user: alice
    git_protocol: https
`;

test('parseHosts reads nested gh config', () => {
  const parsed = parseHosts(SAMPLE);
  assert.equal(parsed['github.com'].user, 'alice');
  assert.equal(parsed['github.com'].oauth_token, 'gho_AAAA1111');
  assert.equal(parsed['github.com'].users.bob.oauth_token, 'gho_BBBB2222');
});

test('parseHosts tolerates empty and comment-only input', () => {
  assert.deepEqual(parseHosts(''), {});
  assert.deepEqual(parseHosts('# just a comment\n'), {});
  assert.deepEqual(parseHosts(null), {});
});

test('parseHosts strips quotes from values', () => {
  const parsed = parseHosts('github.com:\n    user: "alice"\n');
  assert.equal(parsed['github.com'].user, 'alice');
});

test('summariseHosts reports user and token presence', () => {
  const [entry] = summariseHosts(SAMPLE);
  assert.equal(entry.host, 'github.com');
  assert.equal(entry.user, 'alice');
  assert.equal(entry.hasToken, true);
});

test('summariseHosts handles a host with no token', () => {
  const [entry] = summariseHosts('github.com:\n    user: alice\n');
  assert.equal(entry.hasToken, false);
});

test('buildHostsYml round-trips through parseHosts', () => {
  const yml = buildHostsYml('github.com', 'alice', 'gho_TEST');
  const parsed = parseHosts(yml);
  assert.equal(parsed['github.com'].user, 'alice');
  assert.equal(parsed['github.com'].oauth_token, 'gho_TEST');
  assert.equal(parsed['github.com'].users.alice.oauth_token, 'gho_TEST');
});

test('buildHostsYml falls back when login is unknown', () => {
  const parsed = parseHosts(buildHostsYml('github.com', null, 'gho_TEST'));
  assert.equal(parsed['github.com'].user, 'x-access-token');
});

test('parseArgs separates positionals from flags', () => {
  const { argv, flags } = parseArgs(['add', 'work', '--host', 'example.com']);
  assert.deepEqual(argv, ['add', 'work']);
  assert.equal(flags.host, 'example.com');
});

test('parseArgs supports --key=value', () => {
  const { flags } = parseArgs(['--email=me@example.com']);
  assert.equal(flags.email, 'me@example.com');
});

test('parseArgs turns --no-verify into verify=false', () => {
  const { flags } = parseArgs(['add', '--no-verify']);
  assert.equal(flags.verify, false);
});

test('parseArgs camel-cases multi-word flags', () => {
  const { flags } = parseArgs(['use', 'work', '--dry-run']);
  assert.equal(flags.dryRun, true);
});

test('parseArgs expands short flag clusters', () => {
  const { flags } = parseArgs(['-hj']);
  assert.equal(flags.help, true);
  assert.equal(flags.json, true);
});

test('parseArgs treats a bare value flag as "prompt me"', () => {
  // `--token` with no value means prompt securely, keeping it out of history.
  const { flags } = parseArgs(['add', '--token']);
  assert.equal(flags.token, true);
});

test('parseArgs does not swallow a following flag as a value', () => {
  const { flags } = parseArgs(['add', '--token', '--no-verify']);
  assert.equal(flags.token, true);
  assert.equal(flags.verify, false);
});

test('parseArgs still reads a real value after a value flag', () => {
  const { flags } = parseArgs(['add', '--token', 'ghp_abc', '--host', 'example.com']);
  assert.equal(flags.token, 'ghp_abc');
  assert.equal(flags.host, 'example.com');
});

test('parseArgs treats everything after -- as positional', () => {
  const { argv } = parseArgs(['use', '--', '--not-a-flag']);
  assert.deepEqual(argv, ['use', '--not-a-flag']);
});

test('isValidProfileName accepts sane names, rejects unsafe ones', () => {
  for (const ok of ['work', 'personal', 'client-1', 'a.b_c', 'A1']) {
    assert.equal(isValidProfileName(ok), true, `${ok} should be valid`);
  }
  for (const bad of ['', '.', '..', '../evil', 'a/b', 'a\\b', '-leading', 'con', 'NUL', 'x'.repeat(65)]) {
    assert.equal(isValidProfileName(bad), false, `${bad} should be invalid`);
  }
});

test('maskToken hides the middle of a token', () => {
  const masked = maskToken('ghp_abcdefghijklmnop');
  assert.match(masked, /^ghp_\*+mnop$/);
  assert.equal(masked.includes('efghij'), false);
});

test('maskToken handles short and missing values', () => {
  assert.equal(maskToken(''), '(none)');
  assert.equal(maskToken(null), '(none)');
  assert.equal(maskToken('abc'), '***');
});
