// Fixed numbers, glyphs and texts of the terminal window.
import { tr } from '../../../../shared/i18n.module';

/** Most items kept in the DOM: the oldest leave first. */
export const TERMINAL_DOM_LIMIT = 1500;
/** Lines of an error result that stay visible before the "… +N lines" button. */
export const RESULT_PREVIEW_LINES = 6;
/** A result without error is collapsed entirely (only the "… +N lines" button) so the conversation fits on screen. */
export const OK_RESULT_PREVIEW_LINES = 0;
/** A tool input (command, diff, JSON) is always collapsed: the title already shows its start. */
export const INPUT_PREVIEW_LINES = 0;
/** Characters of a tool input shown while collapsed. */
export const INPUT_PREVIEW_CHARS = 0;
/** A very long user prompt (pasted text) is collapsed past this many lines. */
export const PROMPT_PREVIEW_LINES = 24;

/** Hint shown wherever the terminal cannot be opened. */
export const TERMINAL_UNAVAILABLE_HINT = tr('O terminal só fica disponível quando o Crew roda com acesso local (bind 127.0.0.1)');
/** Message of the alert shown when the live stream of an agent fails. */
export const OPEN_ERROR = tr('Não foi possível abrir o terminal. O recurso só funciona no acesso local, com o agente ainda aberto.');
/** Message of the alert shown when the transcript of a history session fails. */
export const SESSION_OPEN_ERROR = tr(
  'Não foi possível abrir a sessão. O histórico só funciona no acesso local, com o transcript ainda no disco.',
);

/** Wait after the last key before searching (the search walks the whole conversation on screen). */
export const SEARCH_DEBOUNCE_MS = 120;
/** How long "Copied" stays visible. */
export const COPIED_MS = 1_500;
/** Distance from the end (px) that still counts as "at the end" for following new messages. */
export const STICK_PX = 32;
/** EventSource.CLOSED (a literal constant, as in the store). */
export const ES_CLOSED = 2;
/** Frames of the Claude Code spinner (back and forth). */
export const SPINNER = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢'];
/** Codex: a neutral spinner (rotating dots) with the same number of frames. */
export const CODEX_SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
/** Milliseconds between spinner frames. */
export const SPINNER_MS = 120;
/** Spinner frames between two refreshes of the elapsed time beside the status text (about one second). */
export const SPINNER_FRAMES_PER_TICK = 8;
/** "⏺" with a text variation selector: it never turns into a colored emoji (the color comes from CSS). */
export const DOT = '⏺︎';
