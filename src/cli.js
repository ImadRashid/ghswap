#!/usr/bin/env node
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { add } from './commands/add.js';
import { doctor } from './commands/doctor.js';
import { importCmd } from './commands/import.js';
import { list } from './commands/list.js';
import { remove } from './commands/remove.js';
import { status } from './commands/status.js';
import { use } from './commands/use.js';
import { bold, cyan, dim, error, info } from './lib/ui.js';

const VERSION = '0.1.0';

const COMMANDS = {
  add,
  use,
  list,
  ls: list,
  status,
  current: status,
  import: importCmd,
  remove,
  rm: remove,
  doctor,
};

// Flags that take a value; everything else is boolean.
const VALUE_FLAGS = new Set(['host', 'token', 'name', 'email']);

export function parseArgs(args) {
  const argv = [];
  const flags = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--') {
      argv.push(...args.slice(i + 1));
      break;
    }

    if (arg.startsWith('--')) {
      let key = arg.slice(2);
      let value;
      const eq = key.indexOf('=');
      if (eq !== -1) {
        value = key.slice(eq + 1);
        key = key.slice(0, eq);
      }

      // --no-verify => flags.verify = false
      if (key.startsWith('no-')) {
        flags[camel(key.slice(3))] = false;
        continue;
      }

      if (VALUE_FLAGS.has(key)) {
        if (value === undefined) {
          value = args[++i];
          if (value === undefined) throw new Error(`Flag --${key} needs a value.`);
        }
        flags[camel(key)] = value;
      } else {
        flags[camel(key)] = value === undefined ? true : value;
      }
      continue;
    }

    if (arg.startsWith('-') && arg.length > 1) {
      for (const ch of arg.slice(1)) {
        if (ch === 'h') flags.help = true;
        else if (ch === 'v') flags.version = true;
        else if (ch === 'f') flags.force = true;
        else if (ch === 'j') flags.json = true;
        else throw new Error(`Unknown flag -${ch}`);
      }
      continue;
    }

    argv.push(arg);
  }

  return { argv, flags };
}

function camel(s) {
  return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function usage() {
  info(`
${bold('ghswap')} ${dim(`v${VERSION}`)} — switch between multiple GitHub accounts

${bold('Usage')}
  ghswap <command> [options]

${bold('Commands')}
  ${cyan('import')} [name]      Save the account you're already logged into
  ${cyan('add')} [name]         Save another account (prompts for a token)
  ${cyan('use')} [name]         Switch to a profile (interactive if no name)
  ${cyan('list')}               List saved profiles
  ${cyan('status')}             Show what gh, git and your keychain report now
  ${cyan('remove')} [name]      Delete a profile
  ${cyan('doctor')}             Check this machine's setup

${bold('Options')}
  -h, --help          Show help (works per command too)
  -v, --version       Print version
  --json              Machine-readable output for list/status
  --dry-run           On ${cyan('use')}: show what would change, write nothing

${bold('Getting started')}
  ${dim('$')} ghswap import work      ${dim('# capture your current login')}
  ${dim('$')} ghswap add personal     ${dim('# add a second account')}
  ${dim('$')} ghswap use personal     ${dim('# switch')}
`);
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    error(err.message);
    return 1;
  }
  const { argv, flags } = parsed;
  const commandName = argv.shift();

  if (flags.version && !commandName) {
    info(VERSION);
    return 0;
  }
  if (!commandName) {
    usage();
    // An explicit --help is a successful request; a bare invocation is a usage error.
    return flags.help ? 0 : 1;
  }

  const command = COMMANDS[commandName];
  if (!command) {
    error(`Unknown command "${commandName}".`);
    info(`Run ${bold('ghswap --help')} to see available commands.`);
    return 1;
  }

  return (await command(argv, flags)) ?? 0;
}

// Only run when invoked as the executable — importing this module (for
// parseArgs in tests, or programmatically) must not execute the CLI.
const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      if (err?.message === 'cancelled') {
        info('\nCancelled.');
        process.exitCode = 130;
        return;
      }
      error(err?.message || String(err));
      if (process.env.GHSWAP_DEBUG) console.error(err);
      process.exitCode = 1;
    });
}
