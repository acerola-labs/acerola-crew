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
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PtyInfo, PtyStatus } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import { claudeLaunch, isExecutableFile } from '../../claude-bin.util';
import { errMsg, log } from '../../log.module';
import { readParents } from '../procinfo.util';
import { adoptClaudePid, type AdoptDeps } from './adopt.module';
import { terminalEnv } from './env.util';
import { PtyError } from './error.util';
import { clampInt, MAX_PTYS, pickAccount, requestedSize, requireDirectory } from './plan.util';
import { ProcessControl } from './process.module';
import { rawScreen } from './raw-screen.util';
import { conversationExists, sessionPidsIn } from './sessions.util';
import { attachClient, disposePty, wirePty } from './stream.module';
import { killOutside, waitForOutsideExit } from './takeover.module';
import type { ExternalProc, Pty, PtyAgentRef, PtyManagerOptions, PtyProcess, ScreenFactory, SpawnPlan, SpawnPty } from './types.type';

/** Ended terminals stay in the list for a while, so the final screen can still be seen. */
const EXITED_KEEP_MS = 10 * 60_000;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INPUT_MAX_CHARS = 64 * 1024;

/** A request for a new session: the folder, and optionally the account and the size. */
type NewSessionRequest = { cwd: unknown; account?: unknown; cols?: unknown; rows?: unknown };

/** Manages the Claude Code terminals on the server: spawn, stream, input, resize, takeover and stop. */
export class PtyManager {
  private ptys = new Map<string, Pty>();
  private seq = 0;
  /** "Take over" in progress per agent: a double click (or two tabs) gets the same result. */
  private takeovers = new Map<string, Promise<PtyInfo>>();
  private readonly now: () => number;
  private readonly processes: ProcessControl;
  private readonly hasConversation: (accountDir: string, sessionId: string) => boolean;
  private readonly createScreen: ScreenFactory;
  private readonly adoptDeps: AdoptDeps;

  constructor(private readonly opts: PtyManagerOptions) {
    this.now = opts.now ?? Date.now;
    this.processes = new ProcessControl(opts);
    this.hasConversation = opts.hasConversation ?? conversationExists;
    this.createScreen = opts.createScreen ?? (() => rawScreen());
    this.adoptDeps = {
      sessionPids: opts.sessionPids ?? sessionPidsIn,
      parents: opts.parents ?? (() => readParents()),
      sleep: this.processes.sleep,
      onChange: () => this.opts.onChange(),
    };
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
  create(request: NewSessionRequest): PtyInfo {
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
    await killOutside(this.processes, ext, (reason) => tr('não consegui encerrar a sessão: {0}', [reason]));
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
    this.requireEnabled();
    const own = this.byAgent(agentId);
    if (own) return { ...own.info };
    const agent = this.mainAgent(agentId);
    if (!SESSION_ID.test(agent.sessionId)) throw new PtyError(409, tr('sessão sem id válido para retomar'));
    if (!agent.cwd) throw new PtyError(409, tr('não sei a pasta desta sessão'));
    // The other takeovers in progress already have a slot promised.
    const plan = this.plan({ cwd: agent.cwd, account: agent.account, cols: size.cols, rows: size.rows }, this.takeovers.size - 1);
    const ext = await this.external(agentId);
    await killOutside(this.processes, ext, (reason) => tr('não consegui encerrar a sessão no outro terminal: {0}', [reason]));
    await waitForOutsideExit(this.processes, agentId, ext);
    const info = this.resumeHere(plan, agent, agentId);
    log.info(tr('Agente {0} assumido pelo escritório (sessão {1}).', [agentId, agent.sessionId]));
    return info;
  }

  /** Opens the taken-over conversation here; a failure says how to continue it by hand (the session there is already shut down). */
  private resumeHere(plan: SpawnPlan, agent: PtyAgentRef, agentId: string): PtyInfo {
    try {
      // Session that has not received any message yet: nothing to resume (nothing is lost by opening a new one).
      const resume = this.hasConversation(plan.account.dir, agent.sessionId) ? agent.sessionId : undefined;
      if (!resume) log.info(tr('Agente {0} ainda não tinha conversa: abrindo uma sessão nova na mesma pasta.', [agentId]));
      return this.spawn(plan, { resume, from: agentId });
    } catch (err) {
      throw new PtyError(
        500,
        tr('a sessão foi encerrada no outro terminal, mas não abriu aqui ({0}); para continuar: claude --resume {1}', [
          errMsg(err),
          agent.sessionId,
        ]),
      );
    }
  }

  /** Connects an SSE client: the current screen first, then the live output. */
  attach(id: string, req: IncomingMessage, res: ServerResponse): void {
    attachClient(this.get(id), req, res);
  }

  input(id: string, data: unknown): void {
    if (typeof data !== 'string' || data.length > INPUT_MAX_CHARS) throw new PtyError(400, tr('entrada inválida'));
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
      disposePty(pty);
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

  /** The 503 that says the terminal is turned off. */
  private requireEnabled(): SpawnPty {
    const spawn = this.opts.spawn;
    if (!spawn) throw new PtyError(503, tr('terminal desligado: {0}', [this.opts.disabledReason ?? tr('indisponível')]));
    return spawn;
  }

  /** Validates a request for a new session (`reserved`: slots already promised to takeovers in progress). */
  private plan(request: NewSessionRequest, reserved = 0): SpawnPlan {
    this.requireEnabled();
    // Before anything else (the "take over" shuts down the session there after this): a claude that does not run would open a terminal that exits right away.
    if (!isExecutableFile(this.opts.claudeBin))
      throw new PtyError(503, tr('o executável do Claude Code não roda: {0} (confira o CREW_CLAUDE_BIN)', [this.opts.claudeBin]));
    const cwd = requireDirectory(request.cwd);
    const account = pickAccount(this.opts.accounts(), request.account);
    const running = [...this.ptys.values()].filter((pty) => pty.info.exitedAt === undefined).length;
    if (running + Math.max(0, reserved) >= MAX_PTYS) throw new PtyError(429, tr('limite de {0} terminais abertos', [MAX_PTYS]));
    return { cwd, account, ...requestedSize(request) };
  }

  private spawn(plan: SpawnPlan, launch: { resume?: string; from?: string } = {}): PtyInfo {
    const spawn = this.requireEnabled();
    const proc = this.open(spawn, plan, launch.resume);
    const pty = this.register(proc, plan, launch);
    wirePty(pty, { now: () => this.now(), onChange: () => this.opts.onChange() });
    const { id } = pty.info;
    log.info(
      launch.resume
        ? tr('Terminal {0} aberto em {1} (conta {2}, retomando {3}).', [id, plan.cwd, plan.account.id, launch.resume])
        : tr('Terminal {0} aberto em {1} (conta {2}).', [id, plan.cwd, plan.account.id]),
    );
    this.opts.onChange();
    void adoptClaudePid(pty, plan.account, this.adoptDeps);
    return { ...pty.info };
  }

  /** Starts Claude Code (or `claude --resume <session>`) in a node-pty process; a failure becomes a 500. */
  private open(spawn: SpawnPty, plan: SpawnPlan, resume: string | undefined): PtyProcess {
    const { cwd, account, cols, rows } = plan;
    const env = terminalEnv(this.opts.env ?? process.env, account);
    try {
      const args = resume ? ['--resume', resume] : [];
      // npm/bun launchers become the real program; an unknown .cmd goes through cmd.exe with the line already escaped
      // (as text, so node-pty does not escape the quotes a second time).
      const run = claudeLaunch(this.opts.claudeBin, args, env);
      return spawn(run.file, run.verbatim ? run.args.join(' ') : run.args, { cwd, cols, rows, env });
    } catch (err) {
      throw new PtyError(500, tr('não consegui abrir o Claude Code: {0}', [errMsg(err)]));
    }
  }

  /** Adds the opened process to the list with its public info and its screen. */
  private register(proc: PtyProcess, plan: SpawnPlan, launch: { resume?: string; from?: string }): Pty {
    const { cwd, account, cols, rows } = plan;
    const id = `p${++this.seq}-${proc.pid}`;
    const info: PtyInfo = { id, pid: proc.pid, cwd, account: account.id, agentId: `${account.id}:${proc.pid}`, startedAt: this.now() };
    if (launch.resume) info.resumed = launch.resume;
    if (launch.from) info.fromAgent = launch.from;
    const pty: Pty = { info, proc, screen: this.createScreen(cols, rows), clients: new Set(), pending: new Map() };
    this.ptys.set(id, pty);
    return pty;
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

  private external(agentId: string): Promise<ExternalProc> {
    return this.processes.confirm(this.mainAgent(agentId), () => this.opts.accounts());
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
    disposePty(pty);
    this.ptys.delete(id);
  }
}
