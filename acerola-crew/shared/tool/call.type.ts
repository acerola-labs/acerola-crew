// The shape of one tool call and of the functions that describe it.
import type { ActivityDescription } from '../activity/part-description.type';

/** One tool call of the agent: its name, its input and the file path it points at (if any). */
export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
  /** `file_path`, `notebook_path` or `path` of the input; empty when there is none. */
  file: string;
}

/** Describes one tool call in words. */
export type ToolDescriber = (call: ToolCall) => ActivityDescription;
