// Texts and phases of the wait for a shell: the command kind badge, the activity line, the explanation box and the "comic
// escalation" of the office character. Pure functions (no DOM), tested in ui/model.module.test.ts.
import type { Activity, ShellJob } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import { formatElapsed } from './format.module';
import type { ShellWait } from './shell-wait.module';

const MINUTE_MS = 60_000;

/** Badge of the command kind. */
export function shellKindLabel(job: Pick<ShellJob, 'kind' | 'background'>): string {
  if (job.kind === 'monitor') return 'monitor';
  return job.background ? tr('segundo plano') : tr('primeiro plano');
}

/** The activity line of whoever waits for a shell. */
export interface ShellLine {
  /** Label of the main shell (or a generic text). */
  label: string;
  /** Stopwatch: "0:42", "12:31", "1:02:10". */
  time: string;
  /** "×2" when waiting for more than one command; "" with a single one. */
  count: string;
  /** Full sentence for tooltips and screen readers: "⏳ Run the suite · 12:31 (2 shells)". */
  text: string;
}

/** Activity line of whoever waits for a shell: "⏳ <label> · <time>" (and "×N" if several). */
export function shellLine(wait: ShellWait, now: number): ShellLine {
  const label = wait.main?.label?.trim() || (wait.foreground ? tr('Esperando o comando terminar') : tr('Esperando o shell terminar'));
  const time = formatElapsed(now - wait.since);
  const jobCount = wait.jobs.length;
  const count = jobCount > 1 ? `×${jobCount}` : '';
  return { label, time, count, text: `⏳ ${label} · ${time}${jobCount > 1 ? ` (${jobCount} shells)` : ''}` };
}

/** Text of the "Esperando o shell" box. */
export function shellBoxText(wait: Pick<ShellWait, 'foreground' | 'jobs'>): string {
  if (wait.foreground) return tr('Está parado num comando no terminal, esperando ele terminar para continuar o turno.');
  const jobCount = wait.jobs.length;
  return jobCount > 1
    ? tr('Terminou o turno e está esperando {0} shells terminarem. A cada um que termina, o agente recebe o resultado.', [jobCount])
    : tr('Terminou o turno e está esperando o shell terminar. Quando ele terminar, o agente recebe o resultado.');
}

/** A phase of the wait. */
export type ShellStage = 'popcorn' | 'spin' | 'cobweb' | 'nap';

/** What a phase of the wait looks like and when it starts. */
export interface ShellStageInfo {
  stage: ShellStage;
  /** From how long of waiting the phase starts (ms). */
  from: number;
  emoji: string;
  /** Short sentence of what the character is doing. */
  text: string;
  /** Explanation for the help. */
  help: string;
}

/** The phases of the wait in the office (the "comic escalation"), by the age of the oldest shell. */
export const SHELL_STAGES: readonly ShellStageInfo[] = [
  {
    stage: 'popcorn',
    from: 0,
    emoji: '🍿',
    text: tr('Comendo pipoca e assistindo ao terminal'),
    help: tr('Até 3 min: recosta na cadeira com um balde de pipoca e assiste ao terminal como se fosse um filme.'),
  },
  {
    stage: 'spin',
    from: 3 * MINUTE_MS,
    emoji: '🪑',
    text: tr('A pipoca acabou: girando na cadeira'),
    help: tr('De 3 a 10 min: a pipoca acaba; braços cruzados, dedos batendo e, de vez em quando, um giro completo na cadeira.'),
  },
  {
    stage: 'cobweb',
    from: 10 * MINUTE_MS,
    emoji: '🕸️',
    text: tr('Já tem teia de aranha na cadeira'),
    help: tr('Depois de 10 min: aparece uma teia de aranha na cadeira (ela cresce depois de 20 min) e escapa um bocejo.'),
  },
  {
    stage: 'nap',
    from: 25 * MINUTE_MS,
    emoji: '😴',
    text: tr('Cochilou esperando o shell'),
    help: tr('Depois de 25 min: cochila na mesa, coberto de teia.'),
  },
];

/** Phase of the wait for a shell running for `elapsedMs`, and how long until the next one (null on the last). */
export function shellStage(elapsedMs: number): ShellStageInfo & { nextIn: number | null } {
  const elapsed = Math.max(0, elapsedMs);
  let index = 0;
  while (index + 1 < SHELL_STAGES.length && elapsed >= SHELL_STAGES[index + 1].from) index++;
  const next = SHELL_STAGES[index + 1];
  return { ...SHELL_STAGES[index], nextIn: next ? next.from - elapsed : null };
}

/** Server marker for the end of a shell (Activity with tool 'ShellDone'; error = failed or interrupted). */
export function shellDoneKind(activity: Pick<Activity, 'tool' | 'error'> | undefined): 'ok' | 'fail' | null {
  if (activity?.tool !== 'ShellDone') return null;
  return activity.error ? 'fail' : 'ok';
}
