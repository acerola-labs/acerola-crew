// Constructors for SYNTHETIC JSONL lines in the Claude Code transcript format (for tests).
// Nothing here comes from real conversations.
import { mkdirSync, mkdtempSync, statSync, writeFileSync, appendFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
const isoTime = (time: number) => new Date(time).toISOString();

/** Optional fields that every synthetic transcript line can carry. */
export interface LineOpts {
  at?: number;
  sessionId?: string;
  agentId?: string;
  gitBranch?: string;
}

function base(type: string, opts: LineOpts): Record<string, unknown> {
  const rec: Record<string, unknown> = {
    type,
    uuid: uuid(),
    timestamp: isoTime(opts.at ?? Date.now()),
    sessionId: opts.sessionId ?? 'sess-teste',
    cwd: '/projetos/demo',
    gitBranch: opts.gitBranch ?? 'main',
    isSidechain: !!opts.agentId,
  };
  if (opts.agentId) rec.agentId = opts.agentId;
  return rec;
}

/** Builders for each kind of transcript line (prompt, assistant, tool result and so on). */
export const LineFixtures = {
  prompt(text: string, opts: LineOpts = {}): string {
    return JSON.stringify({ ...base('user', opts), message: { role: 'user', content: text } });
  },
  meta(text: string, opts: LineOpts = {}): string {
    return JSON.stringify({ ...base('user', opts), isMeta: true, message: { role: 'user', content: text } });
  },
  assistant(
    blocks: Array<Record<string, unknown>>,
    opts: LineOpts & { msgId?: string; stop?: string | null; usage?: Record<string, number>; model?: string } = {},
  ): string {
    return JSON.stringify({
      ...base('assistant', opts),
      requestId: `req_${opts.msgId ?? counter}`,
      message: {
        id: opts.msgId ?? `msg_${++counter}`,
        role: 'assistant',
        model: opts.model ?? 'claude-teste-1',
        content: blocks,
        stop_reason: opts.stop ?? null,
        usage: opts.usage ?? { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 },
      },
    });
  },
  thinking: () => ({ type: 'thinking', thinking: 'hmm', signature: 'x' }),
  text: (text: string) => ({ type: 'text', text }),
  tool: (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id, name, input }),
  result(id: string, content: string, opts: LineOpts & { error?: boolean; toolUseResult?: unknown; extraText?: string } = {}): string {
    const blocks: Array<Record<string, unknown>> = [
      { type: 'tool_result', tool_use_id: id, content, ...(opts.error ? { is_error: true } : {}) },
    ];
    if (opts.extraText) blocks.push({ type: 'text', text: opts.extraText });
    const rec: Record<string, unknown> = { ...base('user', opts), message: { role: 'user', content: blocks } };
    if (opts.toolUseResult !== undefined) rec.toolUseResult = opts.toolUseResult;
    return JSON.stringify(rec);
  },
  system(subtype: string, extra: Record<string, unknown> = {}, opts: LineOpts = {}): string {
    return JSON.stringify({ ...base('system', opts), subtype, ...extra });
  },
  /** Metadata lines without a timestamp (custom-title, ai-title, cost-state...). */
  raw(type: string, fields: Record<string, unknown>): string {
    return JSON.stringify({ type, sessionId: 'sess-teste', ...fields });
  },
  notification(toolUseId: string, status: string, summary: string, opts: LineOpts = {}): string {
    const text = `<task-notification>\n<task-id>t1</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`;
    return JSON.stringify({ ...base('user', opts), origin: { kind: 'task-notification' }, message: { role: 'user', content: text } });
  },
  /**
   * Start of a fork's transcript, as Claude Code writes it: the reference to the parent's context, a COPY of the
   * parent's Agent call (same tool_use id as meta.json) and its result ("Fork started…") with the fork instruction
   * after the <fork-boilerplate> block.
   */
  forkStart(agentId: string, toolUseId: string, directive: string, opts: LineOpts = {}): string[] {
    const ref = JSON.stringify({
      type: 'fork-context-ref',
      agentId,
      parentSessionId: opts.sessionId ?? 'sess-teste',
      parentLastUuid: uuid(),
      contextLength: 42,
    });
    const spawn = JSON.parse(
      LineFixtures.assistant(
        [LineFixtures.tool(toolUseId, 'Agent', { description: 'x', subagent_type: 'fork', prompt: directive, run_in_background: true })],
        {
          ...opts,
          agentId,
          stop: 'tool_use',
        },
      ),
    ) as Record<string, unknown>;
    spawn.parentUuid = null;
    const text = `<fork-boilerplate>\nYou are a worker fork. Do the directive.\n</fork-boilerplate>\n\nYour directive: ${directive}`;
    return [
      ref,
      JSON.stringify(spawn),
      LineFixtures.result(toolUseId, 'Fork started — processing in background', { ...opts, agentId, extraText: text }),
    ];
  },
  /** A background Bash command that was launched: tool_result with the task id (as Claude Code writes it). */
  bgLaunched(toolUseId: string, taskId: string, opts: LineOpts = {}): string {
    return LineFixtures.result(
      toolUseId,
      `Command running in background with ID: ${taskId}. Output is being written to: /tmp/tasks/${taskId}.output`,
      {
        ...opts,
        toolUseResult: { stdout: '', stderr: '', interrupted: false, isImage: false, noOutputExpected: false, backgroundTaskId: taskId },
      },
    );
  },
  /**
   * End of a background shell: 'queue' = queue-operation line (enqueue, at the moment it finishes); 'message' = the
   * notification delivered to the agent as a user message.
   */
  shellNotification(
    via: 'queue' | 'message',
    notice: { taskId: string; toolUseId?: string; status: string; summary?: string },
    opts: LineOpts = {},
  ): string {
    const text = [
      '<task-notification>',
      `<task-id>${notice.taskId}</task-id>`,
      ...(notice.toolUseId ? [`<tool-use-id>${notice.toolUseId}</tool-use-id>`] : []),
      `<output-file>/tmp/tasks/${notice.taskId}.output</output-file>`,
      `<status>${notice.status}</status>`,
      `<summary>${notice.summary ?? `Background command "x" ${notice.status}`}</summary>`,
      '</task-notification>',
    ].join('\n');
    if (via === 'queue') {
      return JSON.stringify({
        type: 'queue-operation',
        operation: 'enqueue',
        timestamp: isoTime(opts.at ?? Date.now()),
        sessionId: opts.sessionId ?? 'sess-teste',
        content: text,
      });
    }
    return JSON.stringify({ ...base('user', opts), origin: { kind: 'task-notification' }, message: { role: 'user', content: text } });
  },
};

/** Does the system keep the POSIX permission bits? On Windows, stat returns 0o666 (or 0o444, if read-only). */
export const HAS_POSIX_MODES = process.platform !== 'win32';

const isFile = (filePath: string): boolean => {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
};

/** The bash.exe next to a git.exe directory (git in <Git>cmd or <Git>mingw64/bin), or undefined. */
function bashBesideGit(dir: string): string | undefined {
  if (!dir || !isAbsolute(dir) || !isFile(join(dir, 'git.exe'))) return undefined;
  // git.exe in <Git>cmd (the Windows PATH) or in <Git>mingw64in (the Git Bash PATH).
  return [resolve(dir, '..', 'bin', 'bash.exe'), resolve(dir, '..', '..', 'bin', 'bash.exe')].find(isFile);
}

/** Git Bash on Windows (the shell where Claude Code runs the hook commands): CLAUDE_CODE_GIT_BASH_PATH or the one from git on the PATH. */
function originalShell(env = process.env): string | true {
  if (process.platform !== 'win32') return true;
  const explicit = (env.CLAUDE_CODE_GIT_BASH_PATH ?? '').trim();
  if (explicit && isFile(explicit)) return explicit;
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    const bash = bashBesideGit(dir);
    if (bash) return bash;
  }
  return true;
}

/**
 * Shell where Claude Code runs the hook and statusline commands, so the installed command really runs: /bin/sh; on
 * Windows, Git Bash. undefined = Windows without Git Bash (the test is skipped).
 */
export function posixShell(): string | undefined {
  if (process.platform !== 'win32') return '/bin/sh';
  const shell = originalShell();
  return typeof shell === 'string' ? shell : undefined;
}

/**
 * symlinkSync for a file, or skips the rest of the test when the system does not let it create the link: on Windows
 * that needs Developer Mode or administrator rights (EPERM). Folder link: `'junction'`, which on Windows needs nothing.
 */
export function symlinkOrSkip(skip: (note: string) => never, target: string, path: string): void {
  try {
    symlinkSync(target, path);
  } catch (err) {
    if (process.platform === 'win32' && (err as NodeJS.ErrnoException).code === 'EPERM')
      skip('o Windows não deixou criar o link (Modo de Desenvolvedor desligado)');
    throw err;
  }
}

/** Temporary folder for a test (deleted with `cleanup`). */
export function tempDir(prefix = 'crew-'): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Writes the lines to a file (creating its folder), each one ending with a newline. */
export function writeLines(path: string, lines: string[]): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, lines.map((entry) => `${entry}\n`).join(''));
}

/** Appends the lines to a file, each one ending with a newline. */
export function appendLines(path: string, lines: string[]): void {
  appendFileSync(path, lines.map((entry) => `${entry}\n`).join(''));
}
