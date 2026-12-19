// Terminal command that reopens an ended history session ("Copy command to resume" button). Pure function: it only
// builds text, runs nothing, never talks to the server and never touches the DOM. The text targets POSIX shells (bash,
// zsh): every path is wrapped in single quotes and only a UUID appears unquoted. Tested in ui/resume.util.test.ts.
import type { AccountInfo, RecentSession } from '../../../shared/types.type';

/** Kind of shell the session ran in, inferred from the project path. */
export type ShellPlatform = 'posix' | 'windows';
/** The session fields needed to build the resume command. */
export type ResumeSession = Pick<RecentSession, 'account' | 'provider' | 'sessionId' | 'project' | 'open'>;
/** The account fields needed to build the resume command. */
export type ResumeAccount = Pick<AccountInfo, 'id' | 'configDir'>;

/** Same expression as server/pty/manager.ts (the client does not import server code). */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;

/** How to resume a session with each tool: binary, config-dir variable and the default account id. */
const TOOLS = {
  claude: { bin: 'claude --resume', envVar: 'CLAUDE_CONFIG_DIR', defaultId: '.claude' },
  codex: { bin: 'codex resume', envVar: 'CODEX_HOME', defaultId: '.codex' },
};

/** Where the session ran, by the path format (the browser may not be on the project's machine). */
export function shellPlatformOf(path: string | undefined): ShellPlatform | undefined {
  if (!path) return undefined;
  if (WINDOWS_DRIVE_PATH.test(path) || path.startsWith('\\\\')) return 'windows';
  if (path.startsWith('/')) return 'posix';
  return undefined;
}

/** POSIX single quotes: nothing expands inside; each `'` becomes `'\''`. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** The `VAR='<dir>' ` prefix for a non-default account, '' for the default one, undefined when it cannot be built safely. */
function accountEnvPrefix(session: ResumeSession, account: ResumeAccount | undefined, tool: (typeof TOOLS)['claude']): string | undefined {
  if (session.account === tool.defaultId) return '';
  const dir = account?.id === session.account ? account.configDir : undefined;
  if (!dir || !dir.startsWith('/') || CONTROL_CHARS.test(dir)) return undefined;
  return `${tool.envVar}=${shellQuote(dir)} `;
}

/** `cd '<dir>' && [VAR='<account>' ]tool <id>`, or `undefined` when it cannot be built safely. */
export function resumeCommand(
  session: ResumeSession,
  account: ResumeAccount | undefined,
  platform: ShellPlatform | undefined = shellPlatformOf(session.project),
): string | undefined {
  if (session.open || platform !== 'posix') return undefined;
  const project = session.project;
  if (!project || CONTROL_CHARS.test(project)) return undefined;
  if (!SESSION_ID.test(session.sessionId)) return undefined;
  const tool = session.provider === 'codex' ? TOOLS.codex : TOOLS.claude;
  const env = accountEnvPrefix(session, account, tool);
  if (env === undefined) return undefined;
  return `cd ${shellQuote(project)} && ${env}${tool.bin} ${session.sessionId}`;
}
