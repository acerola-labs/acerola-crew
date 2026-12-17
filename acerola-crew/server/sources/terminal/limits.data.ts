// Size limits (in characters) applied to every text the terminal shows.

/** User prompts and agent replies. */
export const TEXT_MAX = 20_000;
/** Maximum length (characters) of a thinking block shown in the terminal. */
export const THINKING_MAX = 8_000;
/** Each line of the output of a slash command. */
export const COMMAND_LINE_MAX = 400;
/** Arguments of a tool (command, diff, JSON...). */
export const INPUT_MAX = 2_000;
/** Tool result: characters and lines (anything beyond that comes with `truncated`). */
export const RESULT_MAX = 4_000;
/** Maximum number of lines of a tool result shown in the terminal. */
export const RESULT_MAX_LINES = 120;
/** Detail of a 'system' entry (command output, compaction summary...). */
export const DETAIL_MAX = 4_000;
/** Argument shown in a tool's title: "Bash(…)". */
export const TITLE_ARG_MAX = 100;
/** Text (one line) of a 'system' entry. */
export const SYSTEM_TEXT_MAX = 200;
/**
 * When a text is cut BEFORE being masked (so the expressions do not run over megabytes that will not be shown), the end of
 * the cut may hold half a secret that the expressions do not recognize: those last characters are discarded.
 */
export const TAIL_GUARD = 256;
/** Ids already emitted that are remembered (duplicates are local: the same line or a repeated message). */
export const SEEN_MAX = 20_000;
/** Messages whose text/thinking blocks are remembered to drop repeated lines. */
export const MSG_BLOCKS_MAX = 64;
