// Where the parser puts what it finds: deduplicates entries by id and builds the 'user' and 'system' entries.
import type { TerminalEntry } from '../../../shared/types.type';
import { maskSecrets } from '../../../shared/activity/activity.module';
import { DETAIL_MAX, SEEN_MAX, SYSTEM_TEXT_MAX, TEXT_MAX } from './limits.data';
import { lineAndDetail, marked, prepare } from './text.util';
import type { Rec } from './value.util';

/** Severity of a 'system' entry. */
export type Level = 'info' | 'warn' | 'error';
type SystemEntry = Extract<TerminalEntry, { kind: 'system' }>;

/** One transcript line being read: the parsed JSON, its time, a unique id and the working directory. */
export interface LineContext {
  j: Rec;
  at: number;
  uuid: string;
  cwd?: string;
}

/**
 * Transcript of a fork: it starts with 'fork-context-ref', the COPY of the parent's Agent call and its result, together with
 * the fork's instruction (after the <fork-boilerplate> block). The copy does not belong to the fork.
 */
export interface ForkState {
  phase?: 'expect-spawn' | 'expect-result';
  inheritedSpawn?: string;
}

/** Options of a 'system' entry. */
export interface SystemOptions {
  level?: Level;
  detail?: string;
  suffix?: string;
}

/** Free content of a system line (see `EntrySink.sysContent`). */
export interface SystemContent {
  ctx: LineContext;
  content: string;
  level: Level;
  label?: string;
  suffix?: string;
}

/** Collects the entries of one `push` call; an id already emitted is dropped (the oldest ids are forgotten past a limit). */
export class EntrySink {
  private out: TerminalEntry[] = [];
  private readonly seen = new Set<string>();

  /** Starts the entries of a new line. */
  begin(): void {
    this.out = [];
  }

  /** The entries emitted since `begin`. */
  entries(): TerminalEntry[] {
    return this.out;
  }

  /** Adds the entry unless its id was already emitted. */
  emit(entry: TerminalEntry): void {
    if (this.seen.has(entry.id)) return;
    this.seen.add(entry.id);
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value as string);
    this.out.push(entry);
  }

  /** A prompt of the user. */
  userEntry(ctx: LineContext, raw: string): void {
    const text = marked(prepare(raw, TEXT_MAX));
    if (text) this.emit({ kind: 'user', id: `${ctx.uuid}:u`, at: ctx.at, text });
  }

  /** `text` must come on a single line (oneLine) or be fixed; the masking here is the last guarantee. */
  sys(ctx: LineContext, text: string, options: SystemOptions = {}): void {
    if (!text) return;
    const entry: SystemEntry = {
      kind: 'system',
      id: `${ctx.uuid}${options.suffix ?? ':s'}`,
      at: ctx.at,
      text: maskSecrets(text),
      level: options.level ?? 'info',
    };
    if (options.detail?.trim()) {
      const detail = marked(prepare(options.detail, DETAIL_MAX));
      if (detail) entry.detail = detail;
    }
    this.emit(entry);
  }

  /** Free content of a system line: the first line in the text (with an optional prefix), the rest in the detail. */
  sysContent({ ctx, content, level, label, suffix }: SystemContent): void {
    if (!content.trim()) return;
    const { line, detail } = lineAndDetail(content, label ? 160 : SYSTEM_TEXT_MAX);
    this.sys(ctx, label ? `${label}: ${line}` : line, { level, detail, suffix });
  }
}
