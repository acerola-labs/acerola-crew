import type { PtyScreen } from './types.type';

/** Raw output kept per terminal when @xterm/headless is not available (see rawScreen). */
const MAX_SCROLLBACK = 512 * 1024;

/**
 * Without @xterm/headless: keeps the raw output, cut at the start of a line (never in the middle of an escape
 * sequence). Modes turned on at the very beginning may be lost when replaying.
 */
export function rawScreen(): PtyScreen {
  let buffer = '';
  return {
    write(data, done) {
      buffer += data;
      if (buffer.length > MAX_SCROLLBACK) {
        const cut = buffer.indexOf('\n', buffer.length - MAX_SCROLLBACK);
        buffer = cut === -1 ? '' : buffer.slice(cut + 1);
      }
      done?.();
    },
    resize() {},
    serialize: () => buffer,
    dispose() {
      buffer = '';
    },
  };
}
