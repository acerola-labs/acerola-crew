// Commands of the Codex rollout: the readable text of a command and the type of a completed one.
import { describeTool, type ActivityDescription } from '../../../../../shared/activity/activity.module';
import { unwrapCommand } from '../../command.util';
import { maskedCut } from '../mask.module';
import { rec, str, type Rec } from '../util.util';

/**
 * Readable command of a CommandExecution/exec: `command` is a list (`["/bin/zsh", "-lc", "npm test"]`,
 * `["pwsh.exe", "-Command", "git status"]`, `["cmd.exe", "/c", "dir"]`) or a text. The shell wrapper is removed
 * (`command.ts`); without a wrapper, the words are joined with spaces (those with spaces go between quotes).
 */
export function commandText(cmd: unknown): string {
  return unwrapCommand(cmd).text;
}

/** Activity of each kind of explore command (the first path/name/query of the entry), or undefined when it cannot be described. */
const EXPLORE_ACTIVITY: Record<string, (first: Rec, path: string | undefined) => ActivityDescription | undefined> = {
  read: (_first, path) => (path ? describeTool('Read', { file_path: path }) : undefined),
  list_files: (_first, path) => describeTool('LS', { path: path ?? '' }),
  // Mask first: Grep cuts the search at 26 before the mask, and the start of a token would leak into the text.
  search: (first) => describeTool('Grep', { pattern: maskedCut(str(first.query) ?? '') }),
};

/**
 * Type of a completed command from the CommandExecution `parsed_cmd` (one entry per command segment): only
 * when all entries are read, list or search (`ls && npm test` remains a command); the first one counts.
 * undefined = the Bash heuristic over the unwrapped command applies.
 */
export function parsedCmdActivity(parsed: unknown): ActivityDescription | undefined {
  const list = Array.isArray(parsed) ? parsed.map((entry) => rec(entry)) : [];
  const first = list[0];
  if (!first || !list.every((entry) => entry && Object.hasOwn(EXPLORE_ACTIVITY, String(entry.type)))) return undefined;
  return EXPLORE_ACTIVITY[String(first.type)](first, str(first.path) ?? str(first.name));
}
