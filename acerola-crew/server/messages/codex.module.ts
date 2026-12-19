// Messages from the office to the Codex sessions: `codex queue --thread <threadId> --message <text>` puts the message in the
// thread's queue (it goes in when the session becomes idle; the thread's owner checks the queue about every 10 s; the
// turn it opens carries turn_trigger "queue"). The command must run on the Mac (host), with the account's CODEX_HOME:
// - Node mode: the server itself runs the command (binary CREW_CODEX_BIN or `codex` from PATH);
// - Docker: the host helper (scripts/codex-bridge.ts, npm run codex:bridge) fetches the messages at
//   POST /api/codex/bridge/poll, runs the same command and confirms at POST /api/codex/bridge/ack.
// No shell (execFile), with a deadline, and never with -c, --enable, --disable or --no-daemon (they would change the
// configuration or the session's server). Return 0 ("Queued message <id> for thread <thread>.") = it went into the
// queue — even if nobody has the thread open right now; any other return = failed, and the first line of stderr says
// why ("Error: ... no rollout found for thread id ..."). The command does not start Codex's shared server (daemon): it
// only probes its socket and, with no daemon running, uses an app-server embedded in its own process. Either way, it is
// Codex writing the account's state (the SQLite in CODEX_HOME): the only write to CODEX_HOME that the Crew server
// causes, and only when you send a message.
// Plain Node with no dependencies: it is also imported by the host helper (via tsx).
import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { tr } from '../../shared/i18n.module';

/** Timeout of a `codex queue`. */
export const QUEUE_TIMEOUT_MS = 20_000;
/** Codex thread id (UUID; `codex queue --thread` would also accept names, but Crew only sends ids). */
export const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ERROR_MAX = 300;

/** One `codex queue` job: the account's CODEX_HOME, the thread and the text to queue. */
export interface CodexQueueJob {
  /** The account's CODEX_HOME folder (host path). */
  codexHome: string;
  /** Thread id (AgentInfo.sessionId of the Codex agent). */
  thread: string;
  /** The text as it was typed. */
  text: string;
}

/** Outcome of a queue attempt: ok, or an error message to show. */
export type CodexQueueResult = { ok: true } | { ok: false; error: string };
/** Function that runs a queue job against the Codex binary. */
export type CodexQueueRunner = (job: CodexQueueJob) => Promise<CodexQueueResult>;

function canExecute(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Name of the binary on PATH. On Windows, only `codex.exe`: the `codex` without extension and the `codex.cmd` npm puts
 * alongside are scripts, and execFile (no shell) does not run them.
 */
export const CODEX_BIN_NAME = process.platform === 'win32' ? 'codex.exe' : 'codex';

/** Codex binary: CREW_CODEX_BIN (path to an executable) or `codex` on PATH. undefined = not found. */
export function findCodexBin(env: NodeJS.ProcessEnv, isExecutable: (filePath: string) => boolean = canExecute): string | undefined {
  const explicit = env.CREW_CODEX_BIN?.trim();
  if (explicit) return isExecutable(explicit) ? explicit : undefined;
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    const candidate = join(dir, CODEX_BIN_NAME);
    if (isExecutable(candidate)) return candidate;
  }
  return undefined;
}

/** `codex queue` arguments (with "=": a text that starts with "-" never becomes an option). */
export function queueArgs(thread: string, text: string): string[] {
  return ['queue', `--thread=${thread}`, `--message=${text}`];
}

/** First non-empty line (Codex writes the error as "Error: ..."), cut. */
export function firstLine(text: string | undefined): string | undefined {
  const line = (text ?? '')
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean);
  if (!line) return undefined;
  return line.length > ERROR_MAX ? `${line.slice(0, ERROR_MAX - 1)}…` : line;
}

/** Runs `codex queue` with the given binary. Never rejects: a failure becomes `{ok: false, error}`. */
export function createCodexQueueRunner(bin: string, opts: { env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}): CodexQueueRunner {
  const timeoutMs = opts.timeoutMs ?? QUEUE_TIMEOUT_MS;
  return (job) =>
    new Promise<CodexQueueResult>((done) => {
      if (!THREAD_ID.test(job.thread)) return done({ ok: false, error: tr('id de thread do Codex inválido') });
      if (!isAbsolute(job.codexHome)) return done({ ok: false, error: tr('pasta da conta do Codex inválida') });
      const env = { ...(opts.env ?? process.env), CODEX_HOME: job.codexHome };
      try {
        execFile(
          bin,
          queueArgs(job.thread, job.text),
          { env, timeout: timeoutMs, maxBuffer: 256 * 1024, windowsHide: true, encoding: 'utf8' },
          (err, _stdout, stderr) => {
            if (!err) return done({ ok: true });
            const execError = err as NodeJS.ErrnoException & { killed?: boolean };
            if (execError.killed)
              return done({
                ok: false,
                error: tr('o codex queue não respondeu em {0} s (a mensagem pode ter entrado na fila mesmo assim)', [
                  Math.round(timeoutMs / 1_000),
                ]),
              });
            if (execError.code === 'ENOENT' || execError.code === 'EACCES')
              return done({ ok: false, error: tr('não consegui rodar o Codex ({0})', [bin]) });
            done({ ok: false, error: firstLine(stderr) ?? tr('o codex queue falhou (código {0})', [String(execError.code ?? '?')]) });
          },
        );
      } catch {
        // Argument that cannot be passed to a process (e.g. a NUL character in the text).
        done({ ok: false, error: tr('a mensagem tem caracteres que não dá para mandar ao Codex') });
      }
    });
}
