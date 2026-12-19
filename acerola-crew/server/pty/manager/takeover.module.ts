// The outside half of a takeover: shutting down the process in the other terminal and waiting for it to be gone.
import { tr } from '../../../shared/i18n.module';
import { errMsg, log } from '../../log.module';
import { PtyError } from './error.util';
import type { ProcessControl } from './process.module';
import type { ExternalProc } from './types.type';

/** How long to wait for the outside process to exit before resuming the session here (afterwards, it is killed by force). */
const TAKEOVER_WAIT_MS = 5_000;
/** After a forced kill: how much longer to wait. */
const FORCE_WAIT_MS = 3_000;

/** Asks the outside process to exit; a failure becomes a 500 with the message `describe` gives for the reason. */
export async function killOutside(processes: ProcessControl, ext: ExternalProc, describe: (reason: string) => string): Promise<void> {
  try {
    await processes.kill(ext);
  } catch (err) {
    throw new PtyError(500, describe(errMsg(err)));
  }
}

/** Waits for the outside process to exit; if it does not in time, kills it by force (if still the same) and waits a bit more. */
export async function waitForOutsideExit(processes: ProcessControl, agentId: string, ext: ExternalProc): Promise<void> {
  if (await processes.waitExit(ext.pid, TAKEOVER_WAIT_MS)) return;
  log.warn(tr('Agente {0} não encerrou em {1} s: encerrando à força.', [agentId, TAKEOVER_WAIT_MS / 1000]));
  try {
    if (await processes.stillSame(ext.pid, ext.proc)) processes.forceKill(ext.pid);
  } catch (err) {
    log.warn(tr('Falha ao encerrar à força o processo {0}: {1}', [ext.pid, errMsg(err)]));
  }
  if (!(await processes.waitExit(ext.pid, FORCE_WAIT_MS))) {
    throw new PtyError(500, tr('a sessão no outro terminal não encerrou nem à força; ela continua aberta lá'));
  }
}
