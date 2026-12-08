// The activities that are not tool calls: thinking, answering, finishing, waiting and the end of background shells.
import type { ActivityDescription, MarkedDescription, ShellOutcome } from './activity-description.type';
import { make, MAX_TEXT } from './description-make.util';
import { formatDuration } from './duration.util';
import { tr } from './i18n.module';
import { truncate } from './text-mask.util';

/** Marker (Activity.tool) of the end of a background shell: the world celebrates (or mourns, with `error`). */
export const SHELL_DONE_TOOL = 'ShellDone';
/** Marker (Activity.tool) of the "Waiting for the shell" bubble, synthesized while the status is 'shell'. */
export const SHELL_WAIT_TOOL = 'ShellWait';

/** Shortest room left for the label of a shell bubble. */
const MIN_LABEL_ROOM = 8;
/** A shell that ran for less than this does not show its duration. */
const MIN_SHOWN_SHELL_MS = 1_000;

/** "<prefix><label><suffix>" fitting in MAX_TEXT: only the label is cut (the duration never goes away). */
function fitLabel(prefix: string, label: string | undefined, suffix = ''): string {
  if (!label) return `${prefix.replace(/:\s*$/, '')}${suffix}`;
  const room = Math.max(MIN_LABEL_ROOM, MAX_TEXT - prefix.length - suffix.length);
  return `${prefix}${truncate(label, room)}${suffix}`;
}

/** The icon, text and error flag of how a shell ended. */
interface ShellEnding {
  icon: string;
  text: string;
  error: boolean;
}

/** How each way a shell can end reads: success "Shell terminou: <label> (<duration>)", failure and kill with `error`. */
const SHELL_ENDINGS: Record<ShellOutcome, (label: string | undefined, durationMs: number | undefined) => ShellEnding> = {
  ok: (label, durationMs) => {
    const took = durationMs !== undefined && durationMs >= MIN_SHOWN_SHELL_MS ? ` (${formatDuration(durationMs)})` : '';
    return { icon: '✅', text: fitLabel(tr('Shell terminou: '), label, took), error: false };
  },
  failed: (label) => ({ icon: '❌', text: fitLabel(tr('Shell falhou: '), label), error: true }),
  killed: (label) => ({ icon: '🛑', text: fitLabel(tr('Shell interrompido: '), label), error: true }),
};

/** The end of a background shell (marker 'ShellDone'): an activity with the tool marker, and `error` when it did not succeed. */
function shellDone(label: string | undefined, outcome: ShellOutcome, durationMs?: number, detail?: string): MarkedDescription {
  const ending = SHELL_ENDINGS[outcome](label, durationMs);
  return { ...make('run', ending.icon, ending.text, detail), tool: SHELL_DONE_TOOL, ...(ending.error ? { error: true } : {}) };
}

/** The bubble of the 'shell' status: "Esperando o shell: <label>" (or "Esperando 2 shells: ..."). */
function waitingShell(label?: string, count = 1, detail?: string): MarkedDescription {
  const prefix = count > 1 ? tr('Esperando {0} shells: ', [count]) : tr('Esperando o shell: ');
  return { ...make('wait', '⏳', fitLabel(prefix, label), detail), tool: SHELL_WAIT_TOOL };
}

/** The end of a turn that finished with an error (Codex: task_complete with `error`): still the turn's conclusion, marked as an error. */
function turnFailed(durationMs?: number, detail?: string): ActivityDescription & { error: true } {
  const text = durationMs ? tr('Concluiu com erro em {0}', [formatDuration(durationMs)]) : tr('Concluiu com erro');
  return { ...make('done', '⚠️', text, detail), error: true };
}

/** `byYou: false` = who interrupted was not you (e.g. the Codex subagent aborted when its parent ends). */
function interrupted(byYou = true): ActivityDescription {
  return make('wait', '✋', byYou ? tr('Interrompido por você') : tr('Interrompido'));
}

/** The activities that are not tool calls, by what happened. */
export const SPECIAL = {
  think: (): ActivityDescription => make('think', '💭', tr('Pensando…')),
  respond: (text?: string): ActivityDescription => make('respond', '💬', tr('Escrevendo a resposta'), text),
  turnDone: (durationMs?: number): ActivityDescription =>
    make('done', '✅', durationMs ? tr('Concluiu em {0}', [formatDuration(durationMs)]) : tr('Concluiu')),
  turnFailed,
  error: (tool?: string, detail?: string): ActivityDescription =>
    make('error', '⚠️', tool ? tr('Erro em {0}', [tool]) : tr('Algo deu errado'), detail),
  interrupted,
  compact: (): ActivityDescription => make('compact', '🧹', tr('Organizando a memória (compactando)')),
  waiting: (reason?: string): ActivityDescription =>
    make('wait', '✋', reason ? tr('Precisa de você: {0}', [reason]) : tr('Precisa de você')),
  backgroundResult: (summary?: string): ActivityDescription => make('other', '📬', tr('Recebeu resultado em segundo plano'), summary),
  apiRetry: (): ActivityDescription => make('wait', '🔁', tr('Instabilidade na API, tentando de novo')),
  rejected: (tool?: string): ActivityDescription => make('wait', '🚫', tool ? tr('Você recusou: {0}', [tool]) : tr('Você recusou a ação')),
  cleared: (): ActivityDescription => make('compact', '🧽', tr('Começou uma conversa nova (/clear)')),
  supervising: (): ActivityDescription => make('delegate', '👥', tr('Acompanhando os subagentes')),
  answered: (question?: string): ActivityDescription => make('ask', '💬', tr('Recebeu a sua resposta'), question),
  waitingShell,
  shellDone,
} as const;
