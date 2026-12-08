// "Meu dia": the sections of a day, top to bottom (highlights, legend, hours, projects, waits, accounts), or the note of an
// empty day.
import type { DayStatsResponse, TimedStatus } from '../../../shared/daystats.module';
import { tr } from '../../../shared/i18n.module';
import type { DaySectionEnv } from './daystats-env.type';
import { hoursCard } from './daystats-hours.component';
import { kpisSection, legendSection } from './daystats-kpis.component';
import { highlights, isEmptyDay, roomRows, waitRows } from './daystats-model.module';
import { accountsCard, waitsCard } from './daystats-people.component';
import { roomsCard } from './daystats-rooms.component';
import { h } from './dom.component';
import { formatClock } from './format.module';

/** The note of a day with nothing recorded. */
function emptyDayNote(isToday: boolean): HTMLElement {
  const text = isToday
    ? tr('Ainda não há tempo registrado hoje. Os números aparecem assim que algum agente trabalhar com o Crew aberto.')
    : tr('Nada registrado neste dia.');
  return h('p', { class: 'ui-day__empty', text });
}

/** The sections of the day: only the highlights and a note when nothing was recorded. */
export function daySections(response: DayStatsResponse, env: DaySectionEnv, onToggleStatus: (status: TimedStatus) => void): HTMLElement[] {
  const stats = response.stats;
  const clock = (time: number) => formatClock(time, false);
  const hasCodexWork = stats.accounts.some(
    (account) => env.isCodexAccount(account.id) && account.counts.tokensIn + account.counts.tokensOut > 0,
  );
  const kpis = kpisSection(highlights(stats, clock, hasCodexWork));
  if (isEmptyDay(stats)) return [kpis, emptyDayNote(stats.day === response.today)];
  return [
    kpis,
    legendSection(env.visible, onToggleStatus),
    hoursCard(response, env),
    roomsCard(roomRows(stats.rooms, env.visible), env),
    waitsCard(waitRows(stats.waits, clock), response, env),
    accountsCard(response, env),
  ];
}
