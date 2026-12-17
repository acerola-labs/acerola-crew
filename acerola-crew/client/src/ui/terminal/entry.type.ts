// Types of the conversation shown in the terminal window.
import type { RecentSession, TerminalEntry } from '../../../../shared/types.type';

/** A tool call entry of the transcript. */
export type ToolEntry = Extract<TerminalEntry, { kind: 'tool' }>;
/** A tool result entry of the transcript. */
export type ResultEntry = Extract<TerminalEntry, { kind: 'result' }>;
/** An entry that becomes a row on its own (everything but tools and results). */
export type PlainEntry = Exclude<TerminalEntry, ToolEntry | ResultEntry>;

/** What becomes one row in the terminal: a plain entry, a tool (with its result, once it arrives) or an orphan result. */
export type TerminalItem =
  | { type: 'entry'; key: string; entry: PlainEntry }
  | { type: 'tool'; key: string; tool: ToolEntry; result?: ResultEntry }
  | { type: 'orphan'; key: string; result: ResultEntry };

/** What changed after pushing entries into the log. */
export interface TerminalBatch {
  /** New items, in order (tools already carry the result that arrived in the same batch). */
  added: TerminalItem[];
  /** Results of tools that were already on screen. */
  attached: { toolKey: string; result: ResultEntry }[];
}

/** The collapsed preview of a long text, as plain strings. */
export interface TextPreview {
  /** Full text (without trailing spaces or blank lines). */
  text: string;
  /** What shows while collapsed. */
  head: string;
  /** There is more than the preview shows. */
  collapsed: boolean;
  /** Lines hidden by the preview (0 when the cut fell in the middle of a long line). */
  hiddenLines: number;
  total: number;
}

/** Where to cut the preview: the collapsed text is `text.slice(0, headEnd)` (plus "…" when `ellipsis`). */
export interface PreviewSplit {
  text: string;
  headEnd: number;
  /** The cut fell in the middle of a long line (not at a line break). */
  ellipsis: boolean;
  collapsed: boolean;
  hiddenLines: number;
  total: number;
}

/** The kind of a diff line, which decides its background color. */
export type DiffLineKind = 'add' | 'del' | 'hunk' | 'ctx';

/** The state shown by the status line at the bottom of the window. */
export type TerminalFooterKind = 'working' | 'waiting' | 'shell' | 'idle' | 'ended';

/** The status line at the bottom of the window. */
export interface TerminalFooter {
  kind: TerminalFooterKind;
  text: string;
  /** Since when it has been in this state (for the time beside the text). */
  since?: number;
}

/** What the rest of the interface (drawer, shortcuts, history) uses of the terminal. */
export interface TerminalControl {
  /** Agent with the terminal open (null = closed or showing a history session). */
  readonly agentId: string | null;
  open(agentId: string, opener?: HTMLElement | null): void;
  /** Opens a history session: the transcript conversation or, if it is still open, the agent's live terminal. */
  openSession(session: RecentSession, opener?: HTMLElement | null): void;
  close(): void;
  toggle(agentId: string, opener?: HTMLElement | null): void;
}

/** The current search result: the `index`-th highlight of the row `key`. */
export interface SearchRef {
  key: string;
  index: number;
}
