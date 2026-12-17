// What the manager does to processes it does not own: confirm that an agent's PID is its session, kill it, wait for it to exit.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '../../../shared/i18n.module';
import { pidAlive } from '../../sources/registry.module';
import { readProcInfo, sameProcess, type ProcInfo, type RegisteredProc } from '../procinfo.util';
import { killWithConsoleReset } from '../winkill.module';
import { PtyError } from './error.util';
import type { ExternalProc, PtyAccount, PtyAgentRef, PtyManagerOptions } from './types.type';

/** Main agent id: "<account>:<pid>". */
const MAIN_ID = /^(.+):(\d+)$/;
/** Polling step while waiting for a process to exit. */
const EXIT_POLL_MS = 100;
/** Tolerance between the start times of the same process read twice. */
const SAME_START_SLACK_MS = 1_000;

/** The PID of a main agent whose id is `<account>:<pid>` of its own account; throws 400 when the id says otherwise. */
function agentPid(agent: PtyAgentRef): number {
  const match = MAIN_ID.exec(agent.id);
  const pid = match ? Number(match[2]) : NaN;
  if (!match || match[1] !== agent.account || !Number.isSafeInteger(pid) || pid <= 0)
    throw new PtyError(400, tr('agente sem processo conhecido'));
  return pid;
}

/** The registration of a session as `<account>/sessions/<pid>.json` says it (fields that are not there come back undefined). */
interface SessionRecord {
  sessionId?: unknown;
  startedAt?: unknown;
  procStart?: unknown;
}

/** What the registry says about the process: when it started, by the clock and by the system's own stamp. */
function registeredProc(session: SessionRecord): RegisteredProc {
  return {
    startedAt: typeof session.startedAt === 'number' ? session.startedAt : undefined,
    procStart: typeof session.procStart === 'string' ? session.procStart : undefined,
  };
}

/** Looks at, kills and waits for the processes of sessions opened in other terminals. */
export class ProcessControl {
  readonly isAlive: (pid: number) => boolean;
  readonly sleep: (delayMs: number) => Promise<void>;
  private readonly killPid: (pid: number, proc: ProcInfo) => void | Promise<void>;
  private readonly forceKillPid: (pid: number) => void;
  private readonly procInfo: (pid: number) => Promise<ProcInfo | undefined>;
  private readonly readSession: (accountDir: string, pid: number) => unknown;

  constructor(private readonly opts: PtyManagerOptions) {
    this.procInfo = opts.procInfo ?? ((pid) => readProcInfo(pid));
    this.killPid =
      opts.killPid ??
      (process.platform === 'win32'
        ? (pid, proc) => killWithConsoleReset(pid, proc.fileTime ?? '', () => this.stillSame(pid, proc))
        : (pid) => void process.kill(pid, 'SIGTERM'));
    this.forceKillPid = opts.forceKill ?? ((pid) => void process.kill(pid, 'SIGKILL'));
    this.readSession = opts.readSession ?? ((dir, pid) => JSON.parse(readFileSync(join(dir, 'sessions', `${pid}.json`), 'utf8')));
    this.isAlive = opts.isAlive ?? pidAlive;
    // unref: looking for the PID (adopt) does not keep the opened process alive by itself.
    this.sleep = opts.sleep ?? ((delayMs) => new Promise((finish) => setTimeout(finish, delayMs).unref()));
  }

  /** Asks the process to exit (the way depends on the system). */
  kill(target: ExternalProc): void | Promise<void> {
    return this.killPid(target.pid, target.proc);
  }

  /** Kills the process without asking. */
  forceKill(pid: number): void {
    this.forceKillPid(pid);
  }

  /**
   * Main agent opened outside Crew, confirmed by the account's session registry (same session) and by the
   * system (the process with that PID started when the registry says and is Claude Code).
   */
  async confirm(agent: PtyAgentRef, accounts: () => PtyAccount[]): Promise<ExternalProc> {
    const pid = agentPid(agent);
    const account = accounts().find((candidate) => candidate.id === agent.account);
    if (!account) throw new PtyError(400, tr('conta desconhecida'));
    const session = this.readRegistration(account.dir, pid);
    if (session.sessionId !== agent.sessionId) throw new PtyError(409, tr('o processo não é mais desta sessão'));
    if (!this.isAlive(pid)) throw new PtyError(409, tr('a sessão não está mais aberta'));
    const reg = registeredProc(session);
    const proc = await this.procInfo(pid);
    if (!proc) throw new PtyError(409, tr('não consegui conferir o processo desta sessão (talvez já tenha encerrado)'));
    if (!sameProcess(reg, proc))
      throw new PtyError(409, tr('o processo {0} não é mais esta sessão do Claude Code (registro antigo?)', [pid]));
    return { pid, proc };
  }

  /** The registry record of the session of `pid`; throws 409 when it cannot be read (the session is no longer open). */
  private readRegistration(accountDir: string, pid: number): SessionRecord {
    let registered: unknown;
    try {
      registered = this.readSession(accountDir, pid);
    } catch {
      throw new PtyError(409, tr('a sessão não está mais aberta'));
    }
    return (registered ?? {}) as SessionRecord;
  }

  /** Is the process `pid` still the same as `proc` (alive, same executable and same start)? */
  async stillSame(pid: number, proc: ProcInfo): Promise<boolean> {
    if (!this.isAlive(pid)) return false;
    const now = await this.procInfo(pid);
    if (!now || now.name !== proc.name) return false;
    return proc.fileTime && now.fileTime ? now.fileTime === proc.fileTime : Math.abs(now.startMs - proc.startMs) < SAME_START_SLACK_MS;
  }

  /** Waits for `pid` to exit (true) or for the time to run out (false). */
  async waitExit(pid: number, timeoutMs: number): Promise<boolean> {
    for (let waited = 0; this.isAlive(pid) && waited < timeoutMs; waited += EXIT_POLL_MS) await this.sleep(EXIT_POLL_MS);
    return !this.isAlive(pid);
  }
}
