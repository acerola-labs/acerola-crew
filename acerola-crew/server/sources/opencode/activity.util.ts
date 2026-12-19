// Activity of an OpenCode tool in the office format (shared/activity.ts): the names of the built-in tools become those of
// Claude Code, so the same text and icon show; the rest falls back to the generic description.
import { describeTool, truncate, type ActivityDescription } from '../../../shared/activity/activity.module';

const TOOL_NAMES: Record<string, string> = {
  shell: 'Bash',
  bash: 'Bash',
  read: 'Read',
  edit: 'Edit',
  write: 'Write',
  patch: 'Edit',
  apply_patch: 'Edit',
  glob: 'Glob',
  grep: 'Grep',
  webfetch: 'WebFetch',
  websearch: 'WebSearch',
  task: 'Agent',
  todowrite: 'TodoWrite',
};

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Description of the call `name` (the raw OpenCode name) with the input `input`; `tool` is the normalized name. */
export function describeOpenCodeTool(name: string, input: Record<string, unknown>): { desc: ActivityDescription; tool: string } {
  const tool = TOOL_NAMES[name] ?? name;
  if (tool === 'Agent') {
    const prompt = str(input.description) ?? str(input.prompt);
    return {
      desc: describeTool('Agent', { description: prompt ? truncate(prompt, 60) : undefined, subagent_type: input.subagent_type }),
      tool,
    };
  }
  // OpenCode uses filePath (camelCase); the Claude Code description reads file_path.
  const normalized = input.file_path === undefined && typeof input.filePath === 'string' ? { ...input, file_path: input.filePath } : input;
  return { desc: describeTool(tool, normalized), tool };
}
