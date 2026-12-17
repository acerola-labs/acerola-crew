// Texts of the permission card that depend on the request (title, tooltips, queue line). Pure: no DOM.
import type { PermissionRequestInfo } from '../../../../shared/types.type';
import { formatClock } from '../format.module';
import { tr } from '../../../../shared/i18n.module';

/** The request facts that decide the card's wording. */
export interface LabelContext {
  request: Pick<PermissionRequestInfo, 'icon' | 'text' | 'subagent' | 'questions' | 'queued' | 'createdAt' | 'expiresAt'>;
  /** The request is an AskUserQuestion. */
  ask: boolean;
  /** The request comes from Codex. */
  codex: boolean;
  /** The request comes from the Codex parallel channel. */
  parallel: boolean;
}

/** " · subagent X" suffix ('' without a subagent). */
function subagentSuffix(request: LabelContext['request']): string {
  return request.subagent ? tr(' · subagente {0}', [request.subagent]) : '';
}

/** The technical one-line summary: icon, text and subagent. */
export function techSummary(request: LabelContext['request']): string {
  return `${request.icon} ${request.text}${subagentSuffix(request)}`;
}

/** The line under the title: the technical summary, or the "first answer wins" hint for questions. */
export function whatLine(context: LabelContext): string {
  return context.ask
    ? tr('Aqui ou no terminal: vale a primeira resposta{0}', [subagentSuffix(context.request)])
    : techSummary(context.request);
}

/** The card title. */
export function cardTitle(context: LabelContext): string {
  if (!context.ask) return tr('Pede permissão');
  return (context.request.questions?.length ?? 0) > 1 ? tr('Perguntas para você') : tr('Pergunta para você');
}

/** Tooltip of the countdown. */
export function timerTitle(context: LabelContext): string {
  const { createdAt, expiresAt } = context.request;
  const times = [formatClock(createdAt), formatClock(expiresAt)];
  return context.codex
    ? tr('Pedido feito às {0}. Sem resposta aqui até {1}, o Codex segue sem a decisão do escritório e pede a aprovação no terminal.', times)
    : tr('Pedido feito às {0}. Sem resposta aqui até {1}, o Crew devolve o pedido ao terminal.', times);
}

/** "+2 pedidos deste agente na fila" ('' when nothing is queued). */
export function queueLine(queued: number | undefined): string {
  if (!queued) return '';
  return tr('+{0} {1} deste agente na fila', [queued, queued === 1 ? tr('pedido') : tr('pedidos')]);
}

/** Tooltip of the Deny button. */
export function denyTitle(context: LabelContext): string {
  if (context.parallel) return tr('Recusar: o Codex não roda isto e segue o turno');
  if (context.ask) return tr('Não responder: o agente segue sem a resposta (com o motivo, se você escrever um)');
  return context.codex ? tr('Recusar com um motivo (o Codex pede um)') : '';
}

/** Tooltip of the "Answer in the terminal" button. */
export function terminalTitle(codex: boolean): string {
  return codex
    ? tr('O Crew solta o pedido agora: o Codex mostra a aprovação no terminal')
    : tr('O Crew deixa este pedido de lado: vale o que você responder no terminal');
}
