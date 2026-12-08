// Interactive terminal: Crew opens Claude Code in a pseudo-terminal (node-pty) and the browser shows and
// controls that terminal (xterm.js). Output goes over SSE at GET /api/pty/:id/stream; input, resize and
// shutdown go over POST (routes in http/pty.ts).
//
// Three uses: a new session in a folder; "take over" a session opened in another terminal (that process is
// shut down and the same conversation continues here with `claude --resume`); and stop an agent, whether it is
// here or in another terminal (only processes that the Claude Code session registry confirms as a session, and
// whose start and executable match the registry: pty/procinfo.ts).
//
// Security: whoever controls such a terminal runs commands on the machine. The feature is opt-in (CREW_PTY=1),
// the routes only accept connections from the computer itself (see http/pty.ts), and it stays off in Docker.
import { chmodSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { PtyInfo, PtyStatus } from '../../shared/types.type';
import { frame } from '../http/sse.module';
import { errMsg, log } from '../log.module';
import { pidAlive } from '../sources/registry.module';
import { descendsFrom, readParents, readProcInfo, sameProcess, type ProcInfo, type ProcParent, type RegisteredProc } from './procinfo.util';
import { killWithConsoleReset } from './winkill.module';
import { tr } from '../../shared/i18n.module';
import { claudeLaunch, isExecutableFile } from '../claude-bin.util';

export { claudeBinFrom, findExecutable, isExecutableFile } from '../claude-bin.util';

/** What the manager uses from node-pty (allows swapping it out in tests). */
export interface PtyProcess {
  readonly pid: number;
  onData(callback: (data: string) => void): void;
  onExit(callback: (event: { exitCode: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

/** `args` as text: the command line already escaped, passed through as is (Windows only, as in node-pty). */
export type SpawnPty = (
  file: string,
  args: string[] | string,
  opts: { cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv },
) => PtyProcess;

/** A configured Claude Code account: its id, its config folder and whether it is the default one. */
export interface PtyAccount {
  id: string;
  /** Account config folder (becomes CLAUDE_CONFIG_DIR, except for the default account). */
  dir: string;
  isDefault: boolean;
}

/** What the manager needs to know about a main agent in order to stop or take it over. */
export interface PtyAgentRef {
  id: string;
  kind: 'main' | 'sub';
  account: string;
  sessionId: string;
  cwd?: string;
}

/**
 * Screen of a terminal on the server: receives the output and returns, for whoever connects later (or switches
 * tab), a sequence that rebuilds the current screen with the modes the program turned on (bracketed paste,
 * application keys, alternate screen). `write` may process later: the callback says when that chunk went in.
 */
export interface PtyScreen {
  write(data: string, done?: () => void): void;
  resize(cols: number, rows: number): void;
  serialize(): string;
  dispose(): void;
}

/** Creates a PtyScreen of the given size. */
export type ScreenFactory = (cols: number, rows: number) => PtyScreen;

/** Options that connect the PtyManager to the real process, accounts, agents and environment (tests swap them out). */
export interface PtyManagerOptions {
  spawn: SpawnPty | null;
  /** Why the feature is turned off (when `spawn` is null). */
  disabledReason?: string;
  claudeBin: string;
  accounts: () => PtyAccount[];
  agent: (id: string) => PtyAgentRef | undefined;
  onChange: () => void;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  /**
   * Kills a process from outside (tests). Default: on Windows, kills it and clears its terminal modes
   * (pty/winkill.ts, which checks the exact start again); elsewhere, SIGTERM (Claude Code exits and cleans up by itself).
   */
  killPid?: (pid: number, proc: ProcInfo) => void | Promise<void>;
  /** Forces a kill when the process does not exit in time while taking over (default: SIGKILL; on Windows, TerminateProcess). */
  forceKill?: (pid: number) => void;
  /** Start time and executable of a live process (default: pty/procinfo.ts). */
  procInfo?: (pid: number) => Promise<ProcInfo | undefined>;
  /** Reads `<account>/sessions/<pid>.json` (tests). */
  readSession?: (accountDir: string, pid: number) => unknown;
  /**
   * Does the session already have a recorded conversation (`<account>/projects/<folder>/<session>.jsonl`)? Without it,
   * `claude --resume` exits with "No conversation found": taking over a session that has not received any message yet opens a new one (tests).
   */
  hasConversation?: (accountDir: string, sessionId: string) => boolean;
  /** PIDs with a record in `<account>/sessions/` (tests). */
  sessionPids?: (accountDir: string) => number[];
  /** Parent of each live process (default: pty/procinfo.ts). */
  parents?: () => Promise<Map<number, ProcParent>>;
  /** Screen of each terminal, replayed for whoever connects (default: raw output only; see pty/screen.ts). */
  createScreen?: ScreenFactory;
  isAlive?: (pid: number) => boolean;
  sleep?: (delayMs: number) => Promise<void>;
}

/** Raw output kept per terminal when @xterm/headless is not available (see rawScreen). */
const MAX_SCROLLBACK = 512 * 1024;
/** Ended terminals stay in the list for a while, so the final screen can still be seen. */
const EXITED_KEEP_MS = 10 * 60_000;
/** Maximum number of terminals open at the same time. */
export const MAX_PTYS = 12;
/** How long to wait for the outside process to exit before resuming the session here (afterwards, it is killed by force). */
const TAKEOVER_WAIT_MS = 5_000;
/** After a forced kill: how much longer to wait. */
const FORCE_WAIT_MS = 3_000;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Main agent id: "<account>:<pid>". */
const MAIN_ID = /^(.+):(\d+)$/;
/**
 * When the opened process is not Claude Code itself (a .bat, a wrapper): how long to look, in the session
 * registry, for a new PID that descends from it, and how often to check.
 */
const ADOPT_EVERY_MS = 1_000;
const ADOPT_TRIES = 120;

/**
 * Variables that Claude Code puts in the environment of its own tools. If Crew was started from inside a session,
 * the Claude opened here would think it is a child session (and turn the transcript off).
 */
const INHERITED_SESSION_VARS = [
  'CLAUDECODE',
  'AI_AGENT',
  'CLAUDE_PID',
  'CLAUDE_EFFORT',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SSE_PORT',
];

/**
 * Without @xterm/headless: keeps the raw output, cut at the start of a line (never in the middle of an escape
 * sequence). Modes turned on at the very beginning may be lost when replaying.
 */
export function rawScreen(): PtyScreen {
  let buffer = '';
  return {
    write(data, done) {
      buffer += data;
      if (buffer.length > MAX_SCROLLBACK) {
        const cut = buffer.indexOf('\n', buffer.length - MAX_SCROLLBACK);
        buffer = cut === -1 ? '' : buffer.slice(cut + 1);
      }
      done?.();
    },
    resize() {},
    serialize: () => buffer,
    dispose() {
      buffer = '';
    },
  };
}

interface Pty {
  info: PtyInfo;
  proc: PtyProcess;
  screen: PtyScreen;
  clients: Set<ServerResponse>;
  /** Connecting: these keep new output in a queue until the saved screen is ready. */
  pending: Map<ServerResponse, string[]>;
}

/** Session opened in another terminal, checked: its PID and what the system reports about it. */
interface ExternalProc {
  pid: number;
  proc: ProcInfo;
}

/** What a new session needs, already validated (folder, account and size). */
interface SpawnPlan {
  cwd: string;
  account: PtyAccount;
  cols: number;
  rows: number;
}

/** Error with an HTTP status code, returned to the client as the response status. */
export class PtyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Manages the Claude Code terminals on the server: spawn, stream, input, resize, takeover and stop. */
export class PtyManager {
  private ptys = new Map<string, Pty>();
  private seq = 0;
  /** "Take over" in progress per agent: a double click (or two tabs) gets the same result. */
  private takeovers = new Map<string, Promise<PtyInfo>>();
  private readonly now: () => number;
  private readonly killPid: (pid: number, proc: ProcInfo) => void | Promise<void>;
  private readonly forceKill: (pid: number) => void;
  private readonly procInfo: (pid: number) => Promise<ProcInfo | undefined>;
  private readonly readSession: (accountDir: string, pid: number) => unknown;
  private readonly hasConversation: (accountDir: string, sessionId: string) => boolean;
  private readonly sessionPids: (accountDir: string) => number[];
  private readonly parents: () => Promise<Map<number, ProcParent>>;
  private readonly createScreen: ScreenFactory;
  private readonly isAlive: (pid: number) => boolean;
  private readonly sleep: (delayMs: number) => Promise<void>;

  constructor(private readonly opts: PtyManagerOptions) {
    this.now = opts.now ?? Date.now;
    this.procInfo = opts.procInfo ?? ((pid) => readProcInfo(pid));
    this.killPid =
      opts.killPid ??
      (process.platform === 'win32'
        ? (pid, proc) => killWithConsoleReset(pid, proc.fileTime ?? '', () => this.stillSame(pid, proc))
        : (pid) => void process.kill(pid, 'SIGTERM'));
    this.forceKill = opts.forceKill ?? ((pid) => void process.kill(pid, 'SIGKILL'));
    this.readSession = opts.readSession ?? ((dir, pid) => JSON.parse(readFileSync(join(dir, 'sessions', `${pid}.json`), 'utf8')));
    this.hasConversation = opts.hasConversation ?? conversationExists;
    this.sessionPids = opts.sessionPids ?? sessionPidsIn;
    this.parents = opts.parents ?? (() => readParents());
    this.createScreen = opts.createScreen ?? (() => rawScreen());
    this.isAlive = opts.isAlive ?? pidAlive;
    // unref: looking for the PID (adopt) does not keep the opened process alive by itself.
    this.sleep = opts.sleep ?? ((delayMs) => new Promise((finish) => setTimeout(finish, delayMs).unref()));
  }

  status(): PtyStatus {
    return this.opts.spawn ? { enabled: true } : { enabled: false, reason: this.opts.disabledReason ?? tr('indisponível') };
  }

  list(): PtyInfo[] {
    const now = this.now();
    for (const [id, pty] of this.ptys) {
      if (pty.info.exitedAt !== undefined && now - pty.info.exitedAt > EXITED_KEEP_MS) this.drop(id);
    }
    return [...this.ptys.values()].map((pty) => ({ ...pty.info }));
  }

  /** Opens a new Claude Code session in the folder (absolute `cwd`), in the requested account (or the default one). */
  create(request: { cwd: unknown; account?: unknown; cols?: unknown; rows?: unknown }): PtyInfo {
    return this.spawn(this.plan(request, this.takeovers.size));
  }

  /**
   * Stops a main agent. Opened here: closes its pty. Opened in another terminal: kills the process, but only
   * if the account's session registry confirms that PID is that Claude Code session (and the live process with that PID
   * started when the registry says and is Claude Code).
   */
  async stop(agentId: string): Promise<void> {
    const own = this.byAgent(agentId);
    if (own) {
      this.kill(own);
      return;
    }
    const ext = await this.external(agentId);
    try {
      await this.killPid(ext.pid, ext.proc);
    } catch (err) {
      throw new PtyError(500, tr('não consegui encerrar a sessão: {0}', [errMsg(err)]));
    }
    log.info(tr('Agente {0} encerrado pelo escritório.', [agentId]));
  }

  /**
   * Takes over a session opened in another terminal: kills the process there, waits for it to exit and continues
   * the same conversation here (`claude --resume <session>`, in the original folder and account). What can prevent the
   * new session (folder, account, limit) is checked before killing the one there; repeated requests wait for the first.
   */
  takeover(agentId: string, size: { cols?: unknown; rows?: unknown } = {}): Promise<PtyInfo> {
    const pending = this.takeovers.get(agentId);
    if (pending) return pending;
    const run = this.doTakeover(agentId, size).finally(() => this.takeovers.delete(agentId));
    this.takeovers.set(agentId, run);
    return run;
  }

  private async doTakeover(agentId: string, size: { cols?: unknown; rows?: unknown }): Promise<PtyInfo> {
    // One tick: the request is already in this.takeovers (it counts against the limit below as "this" takeover).
    await Promise.resolve();
    if (!this.opts.spawn) throw new PtyError(503, tr('terminal desligado: {0}', [this.opts.disabledReason ?? tr('indisponível')]));
    const own = this.byAgent(agentId);
    if (own) return { ...own.info };
    const agent = this.mainAgent(agentId);
    if (!SESSION_ID.test(agent.sessionId)) throw new PtyError(409, tr('sessão sem id válido para retomar'));
    if (!agent.cwd) throw new PtyError(409, tr('não sei a pasta desta sessão'));
    // The other takeovers in progress already have a slot promised.
    const plan = this.plan({ cwd: agent.cwd, account: agent.account, cols: size.cols, rows: size.rows }, this.takeovers.size - 1);
    const ext = await this.external(agentId);
    try {
      await this.killPid(ext.pid, ext.proc);
    } catch (err) {
      throw new PtyError(500, tr('não consegui encerrar a sessão no outro terminal: {0}', [errMsg(err)]));
    }
    if (!(await this.waitExit(ext.pid, TAKEOVER_WAIT_MS))) {
      // Did not exit in time: force kill (if it is still the same process) and wait a bit more.
      log.warn(tr('Agente {0} não encerrou em {1} s: encerrando à força.', [agentId, TAKEOVER_WAIT_MS / 1000]));
      try {
        if (await this.stillSame(ext.pid, ext.proc)) this.forceKill(ext.pid);
      } catch (err) {
        log.warn(tr('Falha ao encerrar à força o processo {0}: {1}', [ext.pid, errMsg(err)]));
      }
      if (!(await this.waitExit(ext.pid, FORCE_WAIT_MS))) {
        throw new PtyError(500, tr('a sessão no outro terminal não encerrou nem à força; ela continua aberta lá'));
      }
    }
    let info: PtyInfo;
    try {
      // Session that has not received any message yet: nothing to resume (nothing is lost by opening a new one).
      const resume = this.hasConversation(plan.account.dir, agent.sessionId) ? agent.sessionId : undefined;
      if (!resume) log.info(tr('Agente {0} ainda não tinha conversa: abrindo uma sessão nova na mesma pasta.', [agentId]));
      info = this.spawn(plan, { resume, from: agentId });
    } catch (err) {
      // The session there was already shut down: say how to continue the conversation.
      throw new PtyError(
        500,
        tr('a sessão foi encerrada no outro terminal, mas não abriu aqui ({0}); para continuar: claude --resume {1}', [
          errMsg(err),
          agent.sessionId,
        ]),
      );
    }
    log.info(tr('Agente {0} assumido pelo escritório (sessão {1}).', [agentId, agent.sessionId]));
    return info;
  }

  /** Connects an SSE client: the current screen first, then the live output. */
  attach(id: string, req: IncomingMessage, res: ServerResponse): void {
    const pty = this.get(id);
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    // Output that arrives while the screen is still processing what came before goes to this client's queue.
    const queue: string[] = [];
    pty.pending.set(res, queue);
    const drop = () => {
      pty.pending.delete(res);
      pty.clients.delete(res);
    };
    req.on('close', drop);
    res.on('close', drop);
    res.on('error', drop);
    pty.screen.write('', () => {
      if (!pty.pending.delete(res) || res.writableEnded) return;
      res.write(frame('reset', pty.screen.serialize()));
      for (const data of queue) res.write(frame('data', data));
      if (pty.info.exitedAt !== undefined) res.write(frame('exit', { code: pty.info.exitCode ?? 0 }));
      pty.clients.add(res);
    });
  }

  input(id: string, data: unknown): void {
    if (typeof data !== 'string' || data.length > 64 * 1024) throw new PtyError(400, tr('entrada inválida'));
    this.running(id).proc.write(data);
  }

  resize(id: string, cols: unknown, rows: unknown): void {
    const pty = this.running(id);
    const safeCols = clampInt(cols, 20, 400, 100);
    const safeRows = clampInt(rows, 5, 200, 30);
    pty.proc.resize(safeCols, safeRows);
    pty.screen.resize(safeCols, safeRows);
  }

  /** Kills the process (if still running) or removes it from the list (if already ended). */
  close(id: string): void {
    const pty = this.get(id);
    if (pty.info.exitedAt === undefined) this.kill(pty);
    else {
      this.drop(id);
      this.opts.onChange();
    }
  }

  stopAll(): void {
    for (const pty of this.ptys.values()) {
      for (const client of pty.clients) client.end();
      for (const client of pty.pending.keys()) client.end();
      pty.screen.dispose();
      if (pty.info.exitedAt === undefined) {
        try {
          pty.proc.kill();
        } catch {
          // shutting down the server: nothing to do
        }
      }
    }
    this.ptys.clear();
  }

  /** Validates a request for a new session (`reserved`: slots already promised to takeovers in progress). */
  private plan(request: { cwd: unknown; account?: unknown; cols?: unknown; rows?: unknown }, reserved = 0): SpawnPlan {
    if (!this.opts.spawn) throw new PtyError(503, tr('terminal desligado: {0}', [this.opts.disabledReason ?? tr('indisponível')]));
    // Before anything else (the "take over" shuts down the session there after this): a claude that does not run would open a terminal that exits right away.
    if (!isExecutableFile(this.opts.claudeBin))
      throw new PtyError(503, tr('o executável do Claude Code não roda: {0} (confira o CREW_CLAUDE_BIN)', [this.opts.claudeBin]));
    if (typeof request.cwd !== 'string' || !isAbsolute(request.cwd))
      throw new PtyError(400, tr('informe a pasta do projeto (caminho absoluto)'));
    const cwd = resolve(request.cwd);
    let isDir = false;
    try {
      isDir = statSync(cwd).isDirectory();
    } catch {
      // handled below
    }
    if (!isDir) throw new PtyError(400, tr('pasta não encontrada: {0}', [cwd]));
    const accounts = this.opts.accounts();
    const account =
      typeof request.account === 'string'
        ? accounts.find((candidate) => candidate.id === request.account)
        : (accounts.find((candidate) => candidate.isDefault) ?? accounts[0]);
    if (!account) throw new PtyError(400, tr('conta desconhecida'));
    const running = [...this.ptys.values()].filter((pty) => pty.info.exitedAt === undefined).length;
    if (running + Math.max(0, reserved) >= MAX_PTYS) throw new PtyError(429, tr('limite de {0} terminais abertos', [MAX_PTYS]));
    return { cwd, account, cols: clampInt(request.cols, 20, 400, 100), rows: clampInt(request.rows, 5, 200, 30) };
  }

  private spawn(plan: SpawnPlan, launch: { resume?: string; from?: string } = {}): PtyInfo {
    const spawn = this.opts.spawn;
    if (!spawn) throw new PtyError(503, tr('terminal desligado: {0}', [this.opts.disabledReason ?? tr('indisponível')]));
    const { cwd, account, cols, rows } = plan;
    const env: NodeJS.ProcessEnv = { ...(this.opts.env ?? process.env), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
    for (const k of INHERITED_SESSION_VARS) delete env[k];
    if (account.isDefault) delete env.CLAUDE_CONFIG_DIR;
    else env.CLAUDE_CONFIG_DIR = account.dir;

    let proc: PtyProcess;
    try {
      const args = launch.resume ? ['--resume', launch.resume] : [];
      // npm/bun launchers become the real program; an unknown .cmd goes through cmd.exe with the line already escaped
      // (as text, so node-pty does not escape the quotes a second time).
      const run = claudeLaunch(this.opts.claudeBin, args, env);
      proc = spawn(run.file, run.verbatim ? run.args.join(' ') : run.args, { cwd, cols, rows, env });
    } catch (err) {
      throw new PtyError(500, tr('não consegui abrir o Claude Code: {0}', [errMsg(err)]));
    }
    const id = `p${++this.seq}-${proc.pid}`;
    const info: PtyInfo = { id, pid: proc.pid, cwd, account: account.id, agentId: `${account.id}:${proc.pid}`, startedAt: this.now() };
    if (launch.resume) info.resumed = launch.resume;
    if (launch.from) info.fromAgent = launch.from;
    const pty: Pty = { info, proc, screen: this.createScreen(cols, rows), clients: new Set(), pending: new Map() };
    this.ptys.set(id, pty);
    proc.onData((data) => {
      pty.screen.write(data);
      for (const queue of pty.pending.values()) queue.push(data);
      this.broadcast(pty, 'data', data);
    });
    proc.onExit(({ exitCode }) => {
      pty.info.exitedAt = this.now();
      pty.info.exitCode = exitCode;
      this.broadcast(pty, 'exit', { code: exitCode });
      this.opts.onChange();
    });
    log.info(
      launch.resume
        ? tr('Terminal {0} aberto em {1} (conta {2}, retomando {3}).', [id, cwd, account.id, launch.resume])
        : tr('Terminal {0} aberto em {1} (conta {2}).', [id, cwd, account.id]),
    );
    this.opts.onChange();
    void this.adopt(pty, account);
    return { ...info };
  }

  /**
   * The agent of this terminal is `<account>:<pid of Claude Code>`. Usually the process opened is Claude Code itself;
   * with an intermediary (a .bat, a wrapper), the one writing `<account>/sessions/<pid>.json` is a child process of it.
   * Then the terminal becomes the first new PID in the registry that descends from the opened process.
   */
  private async adopt(pty: Pty, account: PtyAccount): Promise<void> {
    const own = pty.proc.pid;
    // Before the first await: the records that already existed do not belong to this terminal.
    const known = new Set(this.sessionPids(account.dir));
    for (let i = 0; i < ADOPT_TRIES && pty.info.exitedAt === undefined; i++) {
      await this.sleep(ADOPT_EVERY_MS);
      const pids = this.sessionPids(account.dir);
      if (pids.includes(own)) return;
      const fresh = pids.filter((pid) => !known.has(pid));
      if (!fresh.length) continue;
      for (const pid of fresh) known.add(pid);
      const parents = await this.parents();
      const child = fresh.find((pid) => descendsFrom(pid, own, parents));
      if (child === undefined || pty.info.exitedAt !== undefined) continue;
      pty.info.pid = child;
      pty.info.agentId = `${account.id}:${child}`;
      log.info(tr('Terminal {0}: o Claude Code é o processo {1} (aberto por um intermediário).', [pty.info.id, child]));
      this.opts.onChange();
      return;
    }
  }

  private byAgent(agentId: string): Pty | undefined {
    for (const pty of this.ptys.values()) if (pty.info.agentId === agentId && pty.info.exitedAt === undefined) return pty;
    return undefined;
  }

  private mainAgent(agentId: string): PtyAgentRef {
    const agent = this.opts.agent(agentId);
    if (!agent) throw new PtyError(404, tr('agente não encontrado'));
    if (agent.kind !== 'main') throw new PtyError(400, tr('só dá para encerrar ou assumir o agente principal de uma sessão'));
    return agent;
  }

  /**
   * Main agent opened outside Crew, confirmed by the account's session registry (same session) and by the
   * system (the process with that PID started when the registry says and is Claude Code).
   */
  private async external(agentId: string): Promise<ExternalProc> {
    const agent = this.mainAgent(agentId);
    const match = MAIN_ID.exec(agent.id);
    const pid = match ? Number(match[2]) : NaN;
    if (!match || match[1] !== agent.account || !Number.isSafeInteger(pid) || pid <= 0)
      throw new PtyError(400, tr('agente sem processo conhecido'));
    const account = this.opts.accounts().find((candidate) => candidate.id === agent.account);
    if (!account) throw new PtyError(400, tr('conta desconhecida'));
    let registered: unknown;
    try {
      registered = this.readSession(account.dir, pid);
    } catch {
      throw new PtyError(409, tr('a sessão não está mais aberta'));
    }
    const session = (registered ?? {}) as { sessionId?: unknown; startedAt?: unknown; procStart?: unknown };
    if (session.sessionId !== agent.sessionId) throw new PtyError(409, tr('o processo não é mais desta sessão'));
    if (!this.isAlive(pid)) throw new PtyError(409, tr('a sessão não está mais aberta'));
    const reg: RegisteredProc = {
      startedAt: typeof session.startedAt === 'number' ? session.startedAt : undefined,
      procStart: typeof session.procStart === 'string' ? session.procStart : undefined,
    };
    const proc = await this.procInfo(pid);
    if (!proc) throw new PtyError(409, tr('não consegui conferir o processo desta sessão (talvez já tenha encerrado)'));
    if (!sameProcess(reg, proc))
      throw new PtyError(409, tr('o processo {0} não é mais esta sessão do Claude Code (registro antigo?)', [pid]));
    return { pid, proc };
  }

  /** Is the process `pid` still the same as `proc` (alive, same executable and same start)? */
  private async stillSame(pid: number, proc: ProcInfo): Promise<boolean> {
    if (!this.isAlive(pid)) return false;
    const now = await this.procInfo(pid);
    if (!now || now.name !== proc.name) return false;
    return proc.fileTime && now.fileTime ? now.fileTime === proc.fileTime : Math.abs(now.startMs - proc.startMs) < 1_000;
  }

  /** Waits for `pid` to exit (true) or for the time to run out (false). */
  private async waitExit(pid: number, timeoutMs: number): Promise<boolean> {
    for (let waited = 0; this.isAlive(pid) && waited < timeoutMs; waited += 100) await this.sleep(100);
    return !this.isAlive(pid);
  }

  private kill(pty: Pty): void {
    try {
      pty.proc.kill();
    } catch (err) {
      log.warn(tr('Falha ao encerrar o terminal {0}: {1}', [pty.info.id, errMsg(err)]));
    }
  }

  private get(id: string): Pty {
    const pty = this.ptys.get(id);
    if (!pty) throw new PtyError(404, tr('terminal não encontrado'));
    return pty;
  }

  private running(id: string): Pty {
    const pty = this.get(id);
    if (pty.info.exitedAt !== undefined) throw new PtyError(409, tr('o terminal já foi encerrado'));
    return pty;
  }

  private drop(id: string): void {
    const pty = this.ptys.get(id);
    if (!pty) return;
    for (const client of pty.clients) client.end();
    for (const client of pty.pending.keys()) client.end();
    pty.screen.dispose();
    this.ptys.delete(id);
  }

  private broadcast(pty: Pty, event: string, data: unknown): void {
    const framed = frame(event, data);
    for (const client of pty.clients) client.write(framed);
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const rounded = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, rounded));
}

/** Does some project folder of the account have the conversation `<session>.jsonl`? (Does not depend on how Claude Code names the folder.) */
export function conversationExists(accountDir: string, sessionId: string): boolean {
  const projects = join(accountDir, 'projects');
  let dirs: string[];
  try {
    dirs = readdirSync(projects);
  } catch {
    return false;
  }
  return dirs.some((dirName) => {
    try {
      return statSync(join(projects, dirName, `${sessionId}.jsonl`)).size > 0;
    } catch {
      return false;
    }
  });
}

/**
 * Loads node-pty (an optional dependency) and checks that it can open a terminal. Returns null + reason if it cannot:
 * without this, "Take over" would shut down the session there and only then find out it cannot open the one here.
 */
export async function loadPty(): Promise<{ spawn: SpawnPty | null; reason?: string }> {
  let ptySpawn: ((file: string, args: string[] | string, options: Record<string, unknown>) => PtyProcess) | undefined;
  try {
    const mod = (await import('node-pty')) as unknown as {
      spawn?: (file: string, args: string[] | string, options: Record<string, unknown>) => PtyProcess;
      default?: { spawn: (file: string, args: string[] | string, options: Record<string, unknown>) => PtyProcess };
    };
    ptySpawn = mod.spawn ?? mod.default?.spawn;
  } catch (err) {
    return { spawn: null, reason: tr('node-pty não instalado ({0})', [errMsg(err)]) };
  }
  if (!ptySpawn) return { spawn: null, reason: tr('node-pty sem spawn()') };
  const nativeSpawn = ptySpawn;
  const spawn: SpawnPty = (file, args, options) =>
    nativeSpawn(file, args, { name: 'xterm-256color', cwd: options.cwd, cols: options.cols, rows: options.rows, env: options.env });
  // On Windows there is no spawn-helper; the spawn test was designed for macOS and Linux.
  if (process.platform === 'win32') return { spawn };
  const dir = nodePtyDir();
  if (dir) fixSpawnHelper(dir);
  const problem = await spawnProblem(spawn);
  return problem ? { spawn: null, reason: problem } : { spawn };
}

/** Folder of the node-pty package (undefined if it cannot be found). */
function nodePtyDir(): string | undefined {
  try {
    return dirname(createRequire(import.meta.url).resolve('node-pty/package.json'));
  } catch {
    return undefined;
  }
}

/**
 * node-pty 1.1.0 publishes the macOS `spawn-helper` (prebuilds/darwin-*) without execute permission, and no install script
 * restores it: without it, every terminal fails with "posix_spawnp failed". Restores the permission in the folders where
 * node-pty looks for the native binary (the spawn-helper used is the one next to it).
 */
export function fixSpawnHelper(ptyDir: string, platform: NodeJS.Platform = process.platform, arch: string = process.arch): void {
  for (const sub of ['build/Release', 'build/Debug', `prebuilds/${platform}-${arch}`]) {
    const file = join(ptyDir, sub, 'spawn-helper');
    try {
      const mode = statSync(file).mode;
      if (!(mode & 0o100)) chmodSync(file, (mode & 0o777) | 0o111);
    } catch {
      // does not exist (or could not be changed): the spawn test says whether the terminal opens
    }
  }
}

/** Opens a test terminal (Node itself, which exits right away): null if it worked, otherwise the reason. */
export function spawnProblem(spawn: SpawnPty, timeoutMs = 5_000): Promise<string | null> {
  let proc: PtyProcess;
  try {
    proc = spawn(process.execPath, ['-e', ''], { cwd: process.cwd(), cols: 80, rows: 24, env: process.env });
  } catch (err) {
    return Promise.resolve(tr('node-pty não consegue abrir terminais ({0})', [errMsg(err)]));
  }
  return new Promise((finish) => {
    // Opened and did not exit in time: spawn works, which is what matters here.
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        // already exited
      }
      finish(null);
    }, timeoutMs);
    proc.onExit(({ exitCode }) => {
      clearTimeout(timer);
      finish(exitCode === 0 ? null : tr('node-pty abriu o terminal de teste, mas ele saiu com o código {0}', [exitCode]));
    });
  });
}

/** PIDs with a record in `<account>/sessions/<pid>.json`. */
function sessionPidsIn(accountDir: string): number[] {
  try {
    return readdirSync(join(accountDir, 'sessions')).flatMap((fileName) =>
      /^\d+\.json$/.test(fileName) ? [Number(fileName.slice(0, -5))] : [],
    );
  } catch {
    return [];
  }
}
