import process from 'node:process';
import fs from 'node:fs';
import { credentialHelpers } from '../lib/git.js';
import { ghConfigDir, ghswapHome, isWindows } from '../lib/paths.js';
import { exists, hasCommand } from '../lib/util.js';
import { bold, dim, green, info, red, yellow } from '../lib/ui.js';

const HELP = `Usage: ghswap doctor

Check that this machine has what ghswap needs, and suggest fixes.`;

export async function doctor(argv, flags) {
  if (flags.help) {
    info(HELP);
    return 0;
  }

  const checks = [];

  checks.push({
    label: 'git installed',
    ok: hasCommand('git'),
    fix: 'Install git from https://git-scm.com/downloads',
  });

  const gh = hasCommand('gh');
  checks.push({
    label: 'gh CLI installed',
    ok: gh,
    warnOnly: true,
    fix: 'Optional. Install from https://cli.github.com to manage gh auth too.',
  });

  const helpers = credentialHelpers();
  checks.push({
    label: `git credential helper (${helpers.join(', ') || 'none'})`,
    ok: helpers.length > 0,
    fix: `Set one with: git config --global credential.helper ${defaultHelper()}`,
  });

  checks.push({
    label: `gh config dir writable (${ghConfigDir()})`,
    ok: canWrite(ghConfigDir()),
    warnOnly: !gh,
    fix: 'Check permissions on that directory.',
  });

  checks.push({
    label: `ghswap home (${ghswapHome()})`,
    ok: canWrite(ghswapHome()),
    fix: 'Check permissions on your home directory.',
  });

  checks.push({
    label: 'network access to GitHub API',
    ok: await canReachGitHub(),
    warnOnly: true,
    fix: 'Token verification will be skipped while offline.',
  });

  info('');
  let failed = 0;
  for (const c of checks) {
    if (c.ok) {
      info(`${green('✓')} ${c.label}`);
    } else if (c.warnOnly) {
      info(`${yellow('!')} ${c.label}`);
      info(`  ${dim(c.fix)}`);
    } else {
      failed++;
      info(`${red('✗')} ${c.label}`);
      info(`  ${dim(c.fix)}`);
    }
  }

  info('');
  info(dim(`platform: ${process.platform}  node: ${process.version}`));
  info('');
  if (failed) {
    info(`${red(bold(`${failed} problem${failed === 1 ? '' : 's'} found.`))}`);
    return 1;
  }
  info(green(bold('All good.')));
  return 0;
}

function defaultHelper() {
  if (isWindows) return 'manager';
  if (process.platform === 'darwin') return 'osxkeychain';
  return 'store';
}

function canWrite(dir) {
  try {
    // The directory may not exist yet; that's fine as long as we can create it.
    if (!exists(dir)) return true;
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

async function canReachGitHub() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://api.github.com/zen', {
      signal: controller.signal,
      headers: { 'User-Agent': 'ghswap' },
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}
