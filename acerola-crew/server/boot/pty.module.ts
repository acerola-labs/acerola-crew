// Boot of the interactive terminal (open/take over sessions and end agents): opt-in with CREW_PTY=1, only with local bind,
// outside Docker, with node-pty and the claude executable on the PATH.
import { tr } from '../../shared/i18n.module';
import { isDefaultDir } from '../accounts/detect.module';
import type { AccountsService } from '../accounts/service.module';
import { terminalOffReason, type ServerConfig } from '../config.util';
import { log } from '../log.module';
import type { Office } from '../model/office.module';
import { isExecutableFile, loadPty, PtyManager, type ScreenFactory, type SpawnPty } from '../pty/manager.module';
import { loadHeadlessScreen } from '../pty/screen.util';

/** What the boot decides about the interactive terminal: how to spawn, the screen factory and why it is off (if it is). */
export interface PtySupport {
  spawnPty: SpawnPty | null;
  ptyScreen?: ScreenFactory;
  ptyOff?: string;
}

/** What the decision needs: the settings, the CREW_PTY flag, and the `claude` executable found on this computer. */
export interface PtyDecisionInput {
  config: ServerConfig;
  /** The raw CREW_PTY value. */
  ptyFlag: string | undefined;
  /** CREW_PTY accepts the release. */
  ptyOptIn: boolean;
  claudeBin: string | undefined;
}

/** Why the `claude` executable cannot be used, or undefined when it can. */
function claudeBinProblem(claudeBin: string | undefined): string | undefined {
  if (!claudeBin) {
    const setting = process.env.CREW_CLAUDE_BIN?.trim();
    return setting
      ? tr('CREW_CLAUDE_BIN não encontrado no PATH ({0})', [setting])
      : tr('executável "claude" não encontrado no PATH (defina CREW_CLAUDE_BIN)');
  }
  return isExecutableFile(claudeBin) ? undefined : tr('o executável do Claude Code não roda: {0} (confira o CREW_CLAUDE_BIN)', [claudeBin]);
}

/** Why the interactive terminal is off before even trying to load node-pty, or undefined when nothing blocks it. */
function ptyBlockedReason({ config, ptyFlag, ptyOptIn, claudeBin }: PtyDecisionInput): string | undefined {
  if (!ptyOptIn) return ptyFlag ? tr('desligado por CREW_PTY={0}', [ptyFlag]) : tr('desligado (ligue com CREW_PTY=1)');
  if (config.inDocker) return tr('indisponível no Docker (rode com npm start)');
  if (!config.terminal) return tr('mesma trava do terminal ({0})', [terminalOffReason(process.env, config.host, config.inDocker)]);
  return claudeBinProblem(claudeBin);
}

/** Decides whether the interactive terminal can run and, if it can, loads node-pty and the headless screen. */
export async function loadPtySupport(input: PtyDecisionInput): Promise<PtySupport> {
  const blocked = ptyBlockedReason(input);
  if (blocked) return { spawnPty: null, ptyOff: blocked };
  const loaded = await loadPty();
  if (!loaded.spawn) return { spawnPty: null, ptyOff: loaded.reason };
  const screen = await loadHeadlessScreen();
  if (screen.reason)
    log.warn(
      tr('Terminal interativo sem a tela completa ({0}): ao reconectar, modos como a colagem entre colchetes podem se perder.', [
        screen.reason,
      ]),
    );
  return { spawnPty: loaded.spawn, ptyScreen: screen.create ?? undefined, ptyOff: loaded.reason };
}

/** What the manager reads from the rest of the server. */
export interface PtyManagerInput {
  support: PtySupport;
  claudeBin: string | undefined;
  config: ServerConfig;
  accounts: AccountsService;
  office: Office;
}

/** The terminal manager, or undefined when the interactive terminal is off. */
export function createPtyManager({ support, claudeBin, config, accounts, office }: PtyManagerInput): PtyManager | undefined {
  if (!support.spawnPty) return undefined;
  return new PtyManager({
    spawn: support.spawnPty,
    claudeBin: claudeBin ?? 'claude',
    accounts: () => accounts.entries().map((entry) => ({ id: entry.id, dir: entry.dir, isDefault: isDefaultDir(entry.dir, config.home) })),
    agent: (id) => {
      const agent = office.get(id);
      return (
        agent && {
          id: agent.id,
          kind: agent.kind,
          account: agent.account,
          sessionId: agent.sessionId,
          cwd: office.roomPath(agent.roomId),
        }
      );
    },
    onChange: () => office.markDirty(),
    createScreen: support.ptyScreen,
  });
}
