// Short logs without the content of conversations (never log prompts, replies or secrets).

type Level = 'info' | 'warn' | 'error';

let quiet = false;

/** Silences the logs (used in the tests). */
export function setQuiet(silent: boolean): void {
  quiet = silent;
}

function write(level: Level, msg: string): void {
  if (quiet) return;
  const line = `[crew] ${msg}`;
  if (level === 'info') console.log(line);
  else if (level === 'warn') console.warn(line);
  else console.error(line);
}

/** Short error message (no stack), safe to log. */
export function errMsg(err: unknown): string {
  if (err && typeof err === 'object') {
    const error = err as { code?: unknown; message?: unknown };
    if (typeof error.code === 'string') return error.code;
    if (typeof error.message === 'string') return error.message.slice(0, 160);
  }
  return String(err).slice(0, 160);
}

const once = new Set<string>();

/** Logger: info, warn and error lines, plus warnings that are logged only once per key. */
export const log = {
  info: (msg: string) => write('info', msg),
  warn: (msg: string) => write('warn', msg),
  error: (msg: string) => write('error', msg),
  /** Logs only the first occurrence of `key` (avoids flooding the log on polling). */
  warnOnce: (key: string, msg: string) => {
    if (once.has(key)) return;
    once.add(key);
    write('warn', msg);
  },
  /** Lets `key` be logged again (e.g. the problem was solved). */
  clearOnce: (key: string) => void once.delete(key),
};
