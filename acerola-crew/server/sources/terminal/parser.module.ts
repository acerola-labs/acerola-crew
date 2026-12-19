// Full view of the transcript for the terminal: converts the Claude Code JSONL lines into TerminalEntry (prompts, replies,
// tools and their results), with secrets masked and texts truncated. Independent of the activity parser (transcript.ts): here
// the goal is to show the conversation the way Claude Code displays it, not to summarize what the character is doing.
//
// What the transcripts carry (only the structure), and what shapes the rules in this folder:
// - each assistant line carries ONE block (thinking, text or tool_use); the same message (message.id) is spread over several
//   lines. The thinking is almost always empty (only the signature);
// - a prompt typed while the agent is busy arrives as a `queued_command` attachment (commandMode 'prompt'), not as a user line;
//   background task notifications arrive as a user line or as a `queued_command` attachment (the queue-operation lines are only
//   the queue and are ignored);
// - local slash commands and their output come in system `local_command` lines (the output becomes a reply);
// - API errors: one system `api_error` line per attempt and, when Claude Code gives up, a synthetic assistant message with
//   `isApiErrorMessage`.
import type { TerminalEntry } from '../../../shared/types.type';
import { AssistantReader } from './assistant.module';
import { readAttachmentLine } from './attachment.module';
import { EntrySink, type ForkState, type LineContext } from './sink.module';
import { readSystemLine } from './system.module';
import { readUserLine, type ParserState } from './user.module';
import { pick, rec, str, toMs } from './value.util';

/** Stateful parser that turns the lines of a Claude Code JSONL transcript into terminal entries. */
export interface TerminalParser {
  /** Interprets one JSONL line. Invalid or irrelevant lines return []. */
  push(line: string): TerminalEntry[];
}

class Parser implements TerminalParser {
  private lastAt?: number;
  private seq = 0;
  private readonly sink = new EntrySink();
  private readonly fork: ForkState = {};
  private readonly state: ParserState = { sink: this.sink, fork: this.fork };
  private readonly assistant = new AssistantReader(this.sink, this.fork);
  /** What each line type does; summary, file-history-snapshot, queue-operation, custom-title, progress... are ignored. */
  private readonly readers: Record<string, (ctx: LineContext) => void> = {
    user: (ctx) => readUserLine(this.state, ctx),
    assistant: (ctx) => this.assistant.read(ctx),
    system: (ctx) => readSystemLine(this.sink, ctx),
    attachment: (ctx) => readAttachmentLine(this.sink, ctx),
    'fork-context-ref': () => {
      this.fork.phase = 'expect-spawn';
    },
  };

  push(line: string): TerminalEntry[] {
    this.sink.begin();
    try {
      this.line(line);
    } catch {
      // A line that is too strange: whatever already came out of it stays; the read goes on.
    }
    return this.sink.entries();
  }

  private line(raw: string): void {
    if (raw.length < 2) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const j = rec(parsed);
    if (!j) return;
    const stamp = toMs(j.timestamp) ?? toMs(rec(j.attachment)?.timestamp);
    if (stamp !== undefined) this.lastAt = stamp;
    const ctx: LineContext = { j, at: stamp ?? this.lastAt ?? Date.now(), uuid: str(j.uuid) ?? `x${++this.seq}`, cwd: str(j.cwd) };
    pick(this.readers, j.type)?.(ctx);
  }
}

/** Stateful parser: one instance per file read, fed line by line, in file order. */
export function createTerminalParser(): TerminalParser {
  return new Parser();
}
