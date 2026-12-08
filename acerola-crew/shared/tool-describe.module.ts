// Translation of the tool calls of Claude Code into readable activities (Portuguese). Pure code, used by the server (real
// transcripts) and by the demo simulator.
import type { ActivityDescription } from './activity-description.type';
import { make } from './description-make.util';
import { tr } from './i18n.module';
import { maskedCut, recordOf, stringOf } from './text-mask.util';
import type { ToolCall, ToolDescriber } from './tool-call.type';
import { CORE_TOOLS } from './tool-describe-core.module';
import { describeMcp } from './tool-describe-mcp.module';
import { MISC_TOOLS } from './tool-describe-misc.module';
import { TASK_TOOLS } from './tool-describe-tasks.module';

/** Describers of every named tool, by tool name. */
const TOOLS: Record<string, ToolDescriber> = { ...CORE_TOOLS, ...TASK_TOOLS, ...MISC_TOOLS };

/** Longest prompt text in the activity line. */
const MAX_PROMPT_CHARS = 30;

/** Describes a tool call of Claude Code. */
export function describeTool(name: string, rawInput: unknown): ActivityDescription {
  const input = recordOf(rawInput);
  const file = stringOf(input.file_path) || stringOf(input.notebook_path) || stringOf(input.path);
  const call: ToolCall = { name, input, file };
  if (Object.hasOwn(TOOLS, name)) return TOOLS[name](call);
  if (name.startsWith('mcp__')) return describeMcp(name, input);
  return make('other', '🛠️', tr('Usando {0}', [name]));
}

/** The activity for a user prompt. */
export function describePrompt(text: string): ActivityDescription {
  return make('prompt', '📨', tr('Nova tarefa: “{0}”', [maskedCut(text, MAX_PROMPT_CHARS)]), text);
}
