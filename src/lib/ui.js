import process from 'node:process';
import readline from 'node:readline/promises';

const ESC = '';

// Colour only when attached to a TTY and not explicitly disabled. Respects the
// NO_COLOR convention plus FORCE_COLOR for CI logs that do render colour.
const useColor =
  !process.env.NO_COLOR &&
  (process.env.FORCE_COLOR ? true : Boolean(process.stdout.isTTY));

function wrap(open) {
  return (s) => (useColor ? `${ESC}[${open}m${s}${ESC}[0m` : String(s));
}

export const bold = wrap('1');
export const dim = wrap('2');
export const red = wrap('31');
export const green = wrap('32');
export const yellow = wrap('33');
export const cyan = wrap('36');

export function info(msg = '') {
  process.stdout.write(`${msg}\n`);
}

export function success(msg) {
  process.stdout.write(`${green('✓')} ${msg}\n`);
}

export function warn(msg) {
  process.stderr.write(`${yellow('!')} ${msg}\n`);
}

export function error(msg) {
  process.stderr.write(`${red('✗')} ${msg}\n`);
}

function createInterface() {
  return readline.createInterface({ input: process.stdin, output: process.stdout });
}

export async function ask(question, { default: def } = {}) {
  const rl = createInterface();
  try {
    const suffix = def ? ` ${dim(`[${def}]`)}` : '';
    const answer = await rl.question(`${question}${suffix}: `);
    return answer.trim() || def || '';
  } finally {
    rl.close();
  }
}

/** Read a secret without echoing it to the terminal. */
export async function askSecret(question) {
  if (!process.stdin.isTTY) {
    // Piped input: read one line so `echo TOKEN | ghswap add ...` works in CI.
    const rl = createInterface();
    try {
      return (await rl.question('')).trim();
    } finally {
      rl.close();
    }
  }

  process.stdout.write(`${question}: `);
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    function onData(chunk) {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value.trim());
          return;
        }
        if (ch === '') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('cancelled'));
          return;
        }
        if (ch === '' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        // Ignore other control characters (arrow keys arrive as escape runs).
        if (ch >= ' ') value += ch;
      }
    }

    stdin.on('data', onData);
  });
}

export async function confirm(question, { default: def = false } = {}) {
  if (!process.stdin.isTTY) return def;
  const hint = def ? 'Y/n' : 'y/N';
  const answer = (await ask(`${question} ${dim(`(${hint})`)}`)).toLowerCase();
  if (!answer) return def;
  return answer === 'y' || answer === 'yes';
}

/**
 * Numbered picker. Deliberately not an arrow-key TUI: raw-mode cursor
 * rendering is the main source of cross-terminal breakage (Windows cmd,
 * Git Bash, CI). Numbers behave identically everywhere.
 */
export async function select(question, choices) {
  if (!choices.length) throw new Error('no choices to select from');
  info();
  info(bold(question));
  choices.forEach((c, i) => {
    const marker = c.active ? green(' (current)') : '';
    const hint = c.hint ? ` ${dim(c.hint)}` : '';
    info(`  ${cyan(String(i + 1))}) ${c.label}${marker}${hint}`);
  });
  info();

  for (;;) {
    const answer = await ask('Select a number (or q to cancel)');
    if (answer.toLowerCase() === 'q') return null;
    const idx = Number.parseInt(answer, 10);
    if (Number.isInteger(idx) && idx >= 1 && idx <= choices.length) {
      return choices[idx - 1].value;
    }
    warn(`Enter a number between 1 and ${choices.length}.`);
  }
}

function stripAnsi(s) {
  return String(s).replace(new RegExp(`${ESC}\\[[0-9;]*m`, 'g'), '');
}

export function table(rows) {
  if (!rows.length) return;
  const cols = Math.max(...rows.map((r) => r.length));
  const widths = Array.from({ length: cols }, (_, i) =>
    Math.max(...rows.map((r) => stripAnsi(r[i] ?? '').length)),
  );
  for (const row of rows) {
    const line = row
      .map((cell, i) => {
        const s = String(cell ?? '');
        return s + ' '.repeat(Math.max(0, widths[i] - stripAnsi(s).length));
      })
      .join('  ')
      .trimEnd();
    info(line);
  }
}
