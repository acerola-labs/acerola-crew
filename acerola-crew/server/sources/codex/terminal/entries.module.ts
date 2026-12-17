// Writes the TerminalEntry list of one Codex rollout read: masks secrets, cuts the texts by the rules of the Claude Code
// terminal and drops an entry whose id was already written (the call, the output and the item_completed are twins).
import type { TerminalEntry, TerminalInputKind } from '../../../../shared/types.type';
import { maskSecrets } from '../../../../shared/activity/activity.module';
import { tr } from '../../../../shared/i18n.module';
import { marked, prepare, RESULT_MAX, RESULT_MAX_LINES, TEXT_MAX, THINKING_MAX } from '../../terminal.module';
import { promptText } from '../rollout/rollout.util';

type ToolEntry = Extract<TerminalEntry, { kind: 'tool' }>;
type ResultEntry = Extract<TerminalEntry, { kind: 'result' }>;
type SystemEntry = Extract<TerminalEntry, { kind: 'system' }>;

const SEEN_MAX = 20_000;
const MAX_IMAGES_SHOWN = 10;
const SYSTEM_DETAIL_MAX = 4_000;

/** Title and optional input of a tool entry. */
export interface ToolShown {
  title: string;
  input?: string;
  inputKind?: TerminalInputKind;
}

/** Collects the entries of the lines pushed since the last `begin()`; ids already written never come out again. */
export class EntryWriter {
  private out: TerminalEntry[] = [];
  private readonly seen = new Set<string>();

  /** Starts a new batch of entries (the previous batch array stays as it was handed out). */
  begin(): void {
    this.out = [];
  }

  /** The entries written since `begin()`. */
  entries(): TerminalEntry[] {
    return this.out;
  }

  /** Writes the entry unless one with the same id was already written. */
  emit(entry: TerminalEntry): void {
    if (this.seen.has(entry.id)) return;
    this.seen.add(entry.id);
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value as string);
    this.out.push(entry);
  }

  /** A prompt of the user, with a "[imagem]" marker for each attached image. */
  user(id: string, timestamp: number, raw: string, images = 0): void {
    const clean = promptText(raw);
    const pics = images ? Array.from({ length: Math.min(images, MAX_IMAGES_SHOWN) }, () => tr('[imagem]')).join(' ') : '';
    const text = marked(prepare([clean, pics].filter(Boolean).join('\n'), TEXT_MAX));
    if (text) this.emit({ kind: 'user', id: `${id}:u`, at: timestamp, text });
  }

  /** A reply of the agent. */
  assistant(id: string, timestamp: number, raw: string): void {
    const text = marked(prepare(raw, TEXT_MAX));
    if (text) this.emit({ kind: 'assistant', id, at: timestamp, text });
  }

  /** The reasoning summary (an entry without text when the summary is empty). */
  thinking(id: string, timestamp: number, raw: string): void {
    const text = raw.trim() ? marked(prepare(raw, THINKING_MAX)) : '';
    this.emit(text ? { kind: 'thinking', id, at: timestamp, text } : { kind: 'thinking', id, at: timestamp });
  }

  /** A notice of the system (turn finished, interrupted, compacted...), with an optional detail. */
  sys(id: string, timestamp: number, text: string, options: { level?: SystemEntry['level']; detail?: string } = {}): void {
    const entry: SystemEntry = { kind: 'system', id: `${id}:s`, at: timestamp, text: maskSecrets(text), level: options.level ?? 'info' };
    if (options.detail?.trim()) {
      const detail = marked(prepare(options.detail, SYSTEM_DETAIL_MAX));
      if (detail) entry.detail = detail;
    }
    this.emit(entry);
  }

  /** A tool call. */
  tool(id: string, timestamp: number, tool: string, view: ToolShown): void {
    const entry: ToolEntry = { kind: 'tool', id, at: timestamp, tool, title: maskSecrets(view.title) };
    if (view.input) {
      entry.input = view.input;
      entry.inputKind = view.inputKind;
    }
    this.emit(entry);
  }

  /** The result of the tool call `toolId` (its id is `<toolId>:r`, so whichever arrives first wins). */
  result(toolId: string, timestamp: number, raw: string, error: boolean): void {
    const prepared = prepare(raw, RESULT_MAX, RESULT_MAX_LINES);
    const entry: ResultEntry = {
      kind: 'result',
      id: `${toolId}:r`,
      at: timestamp,
      toolUseId: toolId,
      text: prepared.text || tr('(sem saída)'),
    };
    if (error) entry.error = true;
    if (prepared.truncated) entry.truncated = true;
    this.emit(entry);
  }
}
