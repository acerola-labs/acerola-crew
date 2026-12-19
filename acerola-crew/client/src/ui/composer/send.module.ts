// Send status of the message composer (pure part, tested through ui/composer-model.module.test.ts): the phase of
// each send, the status line text and the pace of the delivery polling.
import type { OutboxStatus, Provider } from '../../../../shared/types.type';
import { tr } from '../../../../shared/i18n.module';

/**
 * Phase of an agent's last send: `sending` (the POST has not returned yet), `rejected` (the server refused it: the
 * text stays in the box) or the message status on the server (OutboxStatus).
 */
export type SendPhase = 'sending' | 'rejected' | OutboxStatus;

/** What the composer knows about the last send of one agent. */
export interface SendState {
  phase: SendPhase;
  /** Message id on the server (after the 201). */
  id?: string;
  error?: string;
  /** Last change (epoch ms, page clock). */
  at: number;
}

/** True when the send reached a final phase (nothing left to poll). */
export function isSettled(phase: SendPhase): boolean {
  return phase === 'delivered' || phase === 'failed' || phase === 'rejected';
}

/** "Delivered" disappears on its own after this long; errors stay until the next send. */
export const DELIVERED_SHOW_MS = 12_000;

/** Inputs every status line builder receives. */
interface StatusInput {
  state: SendState;
  now: number;
  codex: boolean;
}

/** Text of a send that failed on the way, with the reason after the label. */
function failure(label: (reason: string) => string, state: SendState): string {
  return label(state.error ?? tr('erro desconhecido'));
}

/**
 * Delivered = it entered the session or its queue (with the agent busy, it only enters when the turn ends). On Codex
 * it is always the queue: the session owner polls it every ~10 s and only uses it while the session is idle.
 */
function deliveredText({ state, now, codex }: StatusInput): string {
  if (now - state.at >= DELIVERED_SHOW_MS) return '';
  return codex
    ? tr('Entregue ✓ na fila da sessão: entra quando o Codex terminar o que está fazendo (até ~10 s)')
    : tr('Entregue ✓ (se o agente estiver ocupado, entra quando ele terminar)');
}

const STATUS_TEXT: Record<SendPhase, (input: StatusInput) => string> = {
  sending: () => tr('Enviando…'),
  queued: ({ codex }) => (codex ? tr('Na fila: entregando ao Codex…') : tr('Na fila: esperando a sessão buscar a mensagem…')),
  sent: () => tr('Entregando à sessão…'),
  delivered: deliveredText,
  rejected: ({ state }) => failure((reason) => tr('Não foi possível mandar: {0}', [reason]), state),
  failed: ({ state }) => failure((reason) => tr('Não foi entregue: {0}', [reason]), state),
};

/** Text of the status line ('' = nothing to show). */
export function sendStatusText(state: SendState | undefined, now: number, provider: Provider = 'claude'): string {
  if (!state) return '';
  return STATUS_TEXT[state.phase]({ state, now, codex: provider === 'codex' });
}

/** Delivery polling: the server takes up to ~90 s to give up (60 s queued + 30 s without confirmation). */
export const POLL_LIMIT_MS = 120_000;

/** Polling pace: [elapsed limit in ms, delay in ms] pairs, fast at first (the session fetches every 2 s). */
const POLL_STEPS: ReadonlyArray<readonly [number, number]> = [
  [10_000, 700],
  [40_000, 1_500],
];
const POLL_SLOW_DELAY_MS = 3_000;

/** Wait until the next poll: fast at the start, more spaced out afterwards. */
export function pollDelay(elapsed: number): number {
  const step = POLL_STEPS.find(([limit]) => elapsed < limit);
  return step ? step[1] : POLL_SLOW_DELAY_MS;
}

/** Error shown when the server no longer knows the message. */
export const LOST_ERROR = tr('o Crew não conhece mais esta mensagem (ele reiniciou?)');
/** Error shown when the poll deadline passed on a Claude Code session. */
export const TIMEOUT_ERROR = tr('sem notícia da entrega: confira no terminal do Claude Code');
/** Error shown when the poll deadline passed on a Codex session. */
export const CODEX_TIMEOUT_ERROR = tr('sem notícia da entrega: confira no Codex');
/** Error shown when the server cannot be reached. */
export const OFFLINE_ERROR = tr('não foi possível falar com o Crew');

/** The poll deadline passed without news: where to check. */
export function timeoutError(provider: Provider = 'claude'): string {
  return provider === 'codex' ? CODEX_TIMEOUT_ERROR : TIMEOUT_ERROR;
}
