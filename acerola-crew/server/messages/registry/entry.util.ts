// Questions about agents and entries that the message registry asks in several places.
import { tr } from '../../../shared/i18n.module';
import type { AgentInfo } from '../../../shared/types.type';
import { ERR_CODEX_UNAVAILABLE } from './limits.config';
import type { Entry } from './types.type';

/** An agent that is still in the office (has not left or finished). */
export function present(agent: AgentInfo | undefined): agent is AgentInfo {
  return !!agent && agent.status !== 'offline' && agent.status !== 'done';
}

/** Whether the message is resolved (delivered or failed). */
export function isFinal(entry: Entry): boolean {
  return entry.msg.status === 'delivered' || entry.msg.status === 'failed';
}

/** Whether a confirmation may still settle the message: it was sent, or it failed only for lack of confirmation. */
export function awaitsConfirmation(entry: Entry): boolean {
  return entry.msg.status === 'sent' || (entry.msg.status === 'failed' && entry.late === true);
}

/**
 * Why the agent does not receive messages now (undefined = it receives). `reachable`: the session has the plugin connected (or,
 * for Codex, there is a deliverer).
 */
export function unavailableReason(agent: AgentInfo, reachable: boolean): string | undefined {
  if (agent.kind !== 'main') return tr('subagentes não recebem mensagens: mande para o agente principal');
  if (!present(agent)) return tr('o agente já saiu do escritório');
  if (!reachable)
    return agent.provider === 'codex'
      ? ERR_CODEX_UNAVAILABLE
      : tr('a sessão não está com o plugin crew-mensagens conectado (npm run mod:install)');
  return undefined;
}
