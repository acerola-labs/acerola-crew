// Keyboard shortcuts of the terminal window.

/** What a key press in the terminal window asks for. */
export type TerminalShortcut = 'find' | 'step' | 'escape';

type KeyState = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/** Ctrl or ⌘ held, without Alt. */
function hasCommandModifier(event: KeyState): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey;
}

/** Escape with no modifier at all. */
function isPlainEscape(event: KeyState): boolean {
  return event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/**
 * The shortcut a key press makes: Ctrl/⌘+F searches, Ctrl/⌘+G (Shift = backwards) steps through the results while the
 * search is open, and a plain Esc closes the search and then the window. Anything else is not a shortcut.
 */
export function terminalShortcut(event: KeyState, searchOpen: boolean): TerminalShortcut | null {
  const key = event.key.toLowerCase();
  const command = hasCommandModifier(event);
  if (command && !event.shiftKey && key === 'f') return 'find';
  if (command && key === 'g' && searchOpen) return 'step';
  return isPlainEscape(event) ? 'escape' : null;
}
