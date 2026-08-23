import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHosts, summariseHosts } from '../src/lib/ghconfig.js';
import { parseArgs } from '../src/cli.js';
import { isValidProfileName, maskToken } from '../src/lib/util.js';
import { buildHostsYml } from '../src/lib/hosts.js';
import { readFileSync } from 'node:fs';
import { compareVersions, detectInstallMethod, isNewer, packageName, shouldCheck } from '../src/lib/update.js';
import { formatCommand, pickInstaller } from '../src/lib/ghinstall.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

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

// --- update checking -------------------------------------------------------

test('compareVersions orders releases numerically, not lexically', () => {
  assert.equal(compareVersions('0.2.0', '0.1.0'), 1);
  assert.equal(compareVersions('0.1.0', '0.2.0'), -1);
  assert.equal(compareVersions('0.1.0', '0.1.0'), 0);
  // The classic bug: "10" sorts before "9" as a string.
  assert.equal(compareVersions('0.10.0', '0.9.0'), 1);
  assert.equal(compareVersions('1.0.0', '0.99.99'), 1);
});

test('compareVersions sorts a prerelease below its own release', () => {
  assert.equal(compareVersions('1.0.0-beta.1', '1.0.0'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0-beta.1'), 1);
  assert.equal(compareVersions('1.0.0-beta.2', '1.0.0-beta.1'), 1);
});

test('compareVersions treats unparseable input as equal rather than newer', () => {
  assert.equal(compareVersions('not-a-version', '1.0.0'), 0);
  assert.equal(compareVersions('1.0.0', ''), 0);
  assert.equal(compareVersions(null, undefined), 0);
});

test('isNewer only fires on a genuine upgrade', () => {
  assert.equal(isNewer('0.2.0', '0.1.0'), true);
  assert.equal(isNewer('0.1.0', '0.1.0'), false);
  assert.equal(isNewer('0.0.9', '0.1.0'), false);
  assert.equal(isNewer('garbage', '0.1.0'), false);
});

test('detectInstallMethod distinguishes a brew formula from npm under brew', () => {
  // A real brew formula lives in a Cellar directory...
  assert.equal(
    detectInstallMethod('/opt/homebrew/Cellar/gswap/0.1.0/bin/gswap').manager,
    'brew',
  );
  // ...whereas this is npm's global dir that merely sits inside brew's prefix.
  assert.equal(
    detectInstallMethod('/opt/homebrew/lib/node_modules/gswap/src/cli.js').manager,
    'npm',
  );
});

test('detectInstallMethod recognises the other global installers', () => {
  assert.equal(detectInstallMethod('/home/u/.volta/tools/image/packages/gswap/x.js').manager, 'volta');
  assert.equal(detectInstallMethod('/home/u/.bun/install/global/node_modules/gswap/x.js').manager, 'bun');
  assert.equal(detectInstallMethod('/home/u/Library/pnpm/global/5/node_modules/gswap/x.js').manager, 'pnpm');
  assert.equal(detectInstallMethod('/usr/local/lib/node_modules/gswap/src/cli.js').manager, 'npm');
});

test('detectInstallMethod handles Windows paths and marks npm unrunnable there', () => {
  const m = detectInstallMethod('C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\gswap\\src\\cli.js', 'win32');
  assert.equal(m.manager, 'npm');
  // npm ships as npm.cmd on Windows, which we refuse to spawn through a shell.
  assert.equal(m.runnable, false);
  assert.equal(detectInstallMethod('/usr/local/lib/node_modules/gswap/x.js', 'linux').runnable, true);
});

test('shouldCheck stays quiet for scripted and non-interactive use', () => {
  const tty = { isTTY: true };
  assert.equal(shouldCheck({}, {}, tty), true);
  assert.equal(shouldCheck({ json: true }, {}, tty), false, 'must not pollute --json output');
  assert.equal(shouldCheck({}, { CI: '1' }, tty), false);
  assert.equal(shouldCheck({}, { GSWAP_NO_UPDATE_CHECK: '1' }, tty), false);
  assert.equal(shouldCheck({}, { NO_UPDATE_NOTIFIER: '1' }, tty), false);
  assert.equal(shouldCheck({}, {}, { isTTY: false }), false, 'must not block a piped run');
});

// --- gh installer selection ------------------------------------------------

test('pickInstaller prefers winget on Windows and only auto-runs safe ones', () => {
  const winget = pickInstaller('win32', (c) => c === 'winget');
  assert.equal(winget.manager, 'winget');
  assert.equal(winget.runnable, true);

  // scoop and choco are shims or need elevation, so we print rather than run.
  assert.equal(pickInstaller('win32', (c) => c === 'scoop').runnable, false);
  assert.equal(pickInstaller('win32', (c) => c === 'choco').runnable, false);
});

test('pickInstaller picks brew on macOS and sudo-free options elsewhere', () => {
  assert.equal(pickInstaller('darwin', (c) => c === 'brew').manager, 'brew');
  assert.equal(pickInstaller('darwin', (c) => c === 'brew').runnable, true);

  const apt = pickInstaller('linux', (c) => c === 'apt-get');
  assert.equal(apt.manager, 'apt');
  assert.equal(apt.runnable, false, 'anything needing sudo must be printed, not run');
});

test('pickInstaller returns null when nothing is available', () => {
  assert.equal(pickInstaller('linux', () => false), null);
  assert.equal(pickInstaller('win32', () => false), null);
});

test('formatCommand never interpolates anything user-supplied', () => {
  const cmd = formatCommand(pickInstaller('darwin', (c) => c === 'brew'));
  assert.equal(cmd, 'brew install gh');
});

test('detectInstallMethod uses the real package name, never a hardcoded one', () => {
  // Guards a supply-chain footgun: "gswap" on npm belongs to someone else, so
  // an upgrade command built from a literal name would install their package.
  const scoped = detectInstallMethod('/usr/local/lib/node_modules/x/cli.js', 'linux', '@me/gswap');
  assert.deepEqual(scoped.command, ['npm', 'install', '-g', '@me/gswap@latest']);
  const brew = detectInstallMethod('/opt/homebrew/Cellar/x/1.0.0/bin/x', 'darwin', 'gh-swap');
  assert.deepEqual(brew.command, ['brew', 'upgrade', 'gh-swap']);
});

test('packageName matches the manifest the CLI reports its version from', () => {
  // If these two ever disagree, the update check points at the wrong package.
  assert.equal(packageName(), pkg.name);
});
