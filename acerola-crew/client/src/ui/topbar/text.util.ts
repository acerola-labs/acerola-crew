// Texts of the top bar that depend on the state: connection pill, "needs you" counter and shells counter.
import type { AgentInfo } from '../../../../shared/types.type';
import type { ConnectionState } from '../../net/store/events.type';
import { tr } from '../../../../shared/i18n.module';
import { formatDuration, formatInt } from '../format.module';
import { shellLine, shellWaitIn } from '../model.module';
import { WAITING_HINT } from './counters.data';

/** How many agents the shells tooltip lists before "… and N more". */
const SHELL_LINES_SHOWN = 6;

const FIXED_CONNECTION_LABEL: Record<Exclude<ConnectionState, 'connecting'>, () => string> = {
  open: () => tr('Conectado'),
  mock: () => tr('Simulação'),
  closed: () => tr('Desconectado'),
};

const CONNECTION_TITLE: Record<ConnectionState, () => string> = {
  mock: () => tr('Dados simulados no navegador (?mock=1)'),
  open: () => tr('Recebendo eventos do servidor em tempo real'),
  closed: () => tr('Sem conexão com o servidor do Crew'),
  connecting: () => tr('Sem conexão com o servidor do Crew'),
};

/** Text of the connection pill; while connecting it says "reconnecting" if the page was connected before. */
export function connectionLabel(connection: ConnectionState, hadOpen: boolean): string {
  if (connection === 'connecting') return hadOpen ? tr('Reconectando…') : tr('Conectando…');
  return FIXED_CONNECTION_LABEL[connection]();
}

/** Tooltip of the connection pill. */
export function connectionTitle(connection: ConnectionState): string {
  return CONNECTION_TITLE[connection]();
}

/** Tooltip of the "needs you" counter: how many requests can be answered from the office, or just the click hint. */
export function waitingCounterTitle(answerable: number): string {
  if (!answerable) return tr('{0}. Clique para ir até o primeiro.', [WAITING_HINT]);
  const requests =
    answerable === 1 ? tr('1 pedido (permissão ou pergunta) dá') : tr('{0} pedidos (permissões ou perguntas) dão', [answerable]);
  const target = answerable === 1 ? tr('ele') : tr('cada um');
  return tr('{0}. {1} para responder por aqui: clique para ir até {2} (P).', [WAITING_HINT, requests, target]);
}

/** Texts of the shells counter for the agents that wait for shells (the longest wait first). */
export function shellsCounterTexts(input: { count: number; agents: AgentInfo[]; all: readonly AgentInfo[]; now: number }): {
  ariaLabel: string;
  title: string;
} {
  const { count, agents, all, now } = input;
  const who = agents.length === 1 ? agents[0].name : tr('{0} agentes', [formatInt(agents.length)]);
  const ariaLabel = tr('{0} {1}; {2} esperando. Ir até o próximo.', [
    formatInt(count),
    count === 1 ? tr('shell rodando') : tr('shells rodando'),
    who,
  ]);
  // Tip: who waits for what, starting with whoever has waited longest.
  const lines = agents.slice(0, SHELL_LINES_SHOWN).map((agent) => {
    const wait = shellWaitIn(agent, all, now)!;
    return `${agent.name}: ${shellLine(wait, now).label} (${formatDuration(now - wait.since)})`;
  });
  if (agents.length > SHELL_LINES_SHOWN) lines.push(tr('… e mais {0}', [agents.length - SHELL_LINES_SHOWN]));
  const title = tr('Shells rodando: {0} terminar.\n{1}\nClique para ir até {2}.', [
    agents.length === 1 ? tr('o agente espera') : tr('os agentes esperam'),
    lines.join('\n'),
    agents.length > 1 ? tr('cada um') : tr('ele'),
  ]);
  return { ariaLabel, title };
}
