// The fixed counters of the top bar (rooms, agents, working, sub-agents, waiting): their keys, words and hints.
import { tr } from '../../../../shared/i18n.module';
import type { Counters } from '../model.module';

/** A fixed counter: which count it shows, how it reads in singular and plural, and its tooltip. */
export interface CounterDefinition {
  key: Exclude<keyof Counters, 'shells'>;
  singular: string;
  plural: string;
  hint: string;
}

/** Fixed counters, in display order (the shells counter is separate: it only shows while shells are running). */
export const COUNTERS: CounterDefinition[] = [
  { key: 'rooms', singular: tr('sala'), plural: tr('salas'), hint: tr('Salas abertas (uma por projeto)') },
  { key: 'agents', singular: tr('agente'), plural: tr('agentes'), hint: tr('Agentes no escritório (principais e subagentes)') },
  { key: 'working', singular: tr('trabalhando'), plural: tr('trabalhando'), hint: tr('Agentes processando um pedido agora') },
  { key: 'subagents', singular: tr('subagente'), plural: tr('subagentes'), hint: tr('Subagentes em atividade') },
  {
    key: 'waiting',
    singular: tr('precisa de você'),
    plural: tr('precisam de você'),
    hint: tr('Agentes esperando sua resposta no terminal'),
  },
];

/** Tooltip of the "needs you" counter before the click hint is added. */
export const WAITING_HINT = COUNTERS.find((counter) => counter.key === 'waiting')!.hint;
