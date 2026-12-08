// "Meu dia": the highlight tiles (waiting time, longest wait, sessions, tokens, cost). Pure functions (no DOM), tested through
// ui/daystats-model.module.test.ts.
import type { DayStats } from '../../../shared/daystats.module';
import { tr } from '../../../shared/i18n.module';
import { formatAgentTime } from './daystats-status.module';
import { formatInt, formatTokens, formatUSD, plural } from './format.module';

/** The texts of the highlight tiles. */
export interface Highlights {
  waiting: string;
  waitingMs: number;
  /** The longest wait as one line (duration, who, where and when), or empty without waits. */
  longest: string;
  /** Sentence with the wall-clock time somebody waited for the user. */
  wall: string;
  waits: string;
  working: string;
  sessions: string;
  subagents: string;
  tokens: string;
  tokensDetail: string;
  /** "—" when the transcripts brought no cost. */
  cost: string;
  costHint: string;
  prompts: string;
  /** Tool calls and finished tasks on one line. */
  activity: string;
}

/** The hint of the cost tile: where the cost comes from, or why there is none. */
function costHint(costUSD: number, tokens: number, codex: boolean): string {
  if (costUSD > 0)
    return codex ? tr('Só do Claude Code: o Codex não grava custo, só tokens') : tr('Custo calculado pelo próprio Claude Code');
  if (tokens > 0) return codex ? tr('O Codex não grava custo, só tokens') : tr('Os transcripts não trouxeram o custo');
  return tr('Nenhum gasto registrado');
}

/** The "waits" line of the hero tile: the count, or why there is none. */
function waitsText(waits: number, waitingMs: number): string {
  if (waits) return plural(waits, tr('espera'), tr('esperas'));
  return waitingMs > 0 ? tr('só esperas de poucos segundos') : tr('nenhuma espera');
}

/** The longest wait of the day as one line (duration, agent, project and clock time), or '' without waits. */
function longestWaitText(top: DayStats['waits'][number] | undefined, clock: (time: number) => string): string {
  if (!top) return '';
  return tr('{0} · {1} em {2}, às {3}{4}', [
    formatAgentTime(top.ms),
    top.agentName,
    top.roomName,
    clock(top.start),
    top.ongoing ? tr(' (ainda esperando)') : '',
  ]);
}

/**
 * `codex` = some Codex account worked in the day: the cost is only Claude Code's (Codex does not record cost, only
 * tokens), and the hint says so.
 */
export function highlights(stats: DayStats, clock: (time: number) => string, codex = false): Highlights {
  const totals = stats.totals;
  const counts = totals.counts;
  const tokens = counts.tokensIn + counts.tokensOut;
  return {
    waiting: formatAgentTime(totals.ms.waiting),
    waitingMs: totals.ms.waiting,
    longest: longestWaitText(stats.waits[0], clock),
    wall: totals.waitWallMs > 0 ? tr('Alguém esperou por você durante {0} do dia', [formatAgentTime(totals.waitWallMs)]) : '',
    waits: waitsText(totals.waits, totals.ms.waiting),
    working: formatAgentTime(totals.ms.working),
    sessions: formatInt(totals.sessions),
    subagents: plural(totals.subagents, tr('subagente'), tr('subagentes')),
    tokens: formatTokens(tokens),
    tokensDetail: tr('{0} entrada · {1} saída', [formatTokens(counts.tokensIn), formatTokens(counts.tokensOut)]),
    cost: counts.costUSD > 0 ? formatUSD(counts.costUSD) : '—',
    costHint: costHint(counts.costUSD, tokens, codex),
    prompts: formatInt(counts.prompts),
    activity: `${plural(counts.toolCalls, tr('ferramenta'), tr('ferramentas'))} · ${plural(counts.tasksDone, tr('tarefa concluída'), tr('tarefas concluídas'))}`,
  };
}
