// Parsing of Claude Code JSONL transcripts (main session and subagents); the parts live in `transcript/`.
// Each line updates a TranscriptState (titles, tasks, stats...) and may produce
// activities (what the character is doing) and signals (subagent lifecycle).
// Unknown line types are ignored; an invalid line never breaks reading.
export { applyTaskOp, type TaskOp } from './transcript/tasks.util';
export type {
  LineResult,
  ParseContext,
  ParsedActivity,
  ShellEvent,
  SpawnInfo,
  TranscriptSignal,
  TranscriptState,
} from './transcript/state.type';
export { createTranscriptState, titleOf } from './transcript/state.util';
export { backgroundIdOf, forkDirective, parseTaskNotification } from './transcript/text.util';
export { parseLine } from './transcript/parse.module';
export { mergePrefix, scanPrefix } from './transcript/prefix.module';
