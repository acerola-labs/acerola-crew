// One row of the "running shells" list: icon, label, elapsed time, kind badge, start time and the collapsible command.
import type { ShellJob } from '../../../../shared/types.type';
import { copyButton } from './parts.component';
import { h, setAttr, setHidden, setText, setTitle, setVariant } from '../dom.component';
import { formatClock, formatDateTime, formatDuration, formatElapsed } from '../format.module';
import { shellKindLabel } from '../model.module';
import { tr } from '../../../../shared/i18n.module';

/** The parts of a shell row that get updated. */
interface ShellRefs {
  icon: HTMLElement;
  label: HTMLElement;
  time: HTMLElement;
  badge: HTMLElement;
  since: HTMLElement;
  details: HTMLDetailsElement;
  command: HTMLElement;
}

const shellRefs = new WeakMap<HTMLElement, ShellRefs>();

/** The badge variant of a shell: monitor, background or foreground. */
function shellKindVariant(job: ShellJob): string {
  if (job.kind === 'monitor') return 'monitor';
  return job.background ? 'bg' : 'fg';
}

/** Creates an empty shell row. */
export function createShellItem(): HTMLElement {
  const icon = h('span', { class: 'ui-shell__icon', attrs: { 'aria-hidden': 'true' } });
  const label = h('span', { class: 'ui-shell__label' });
  const time = h('time', { class: 'ui-shell__time' });
  const badge = h('span', { class: 'ui-shell__badge' });
  const since = h('span', { class: 'ui-shell__since' });
  const command = h('pre', { class: 'ui-mono' });
  const details = h(
    'details',
    { class: 'ui-shell__cmd' },
    h('summary', { text: tr('Comando') }),
    h(
      'div',
      { class: 'ui-shell__cmd-body' },
      command,
      copyButton(() => command.textContent ?? '', tr('Copiar comando')),
    ),
  );
  const item = h(
    'li',
    { class: 'ui-shell' },
    h('div', { class: 'ui-shell__head' }, icon, label, time),
    h('div', { class: 'ui-shell__meta' }, badge, since),
    details,
  );
  shellRefs.set(item, { icon, label, time, badge, since, details, command });
  return item;
}

/** Fills a shell row from the job. */
export function updateShellItem(item: HTMLElement, job: ShellJob, now: number): void {
  const refs = shellRefs.get(item)!;
  setText(refs.icon, job.kind === 'monitor' ? '📡' : '💻');
  setText(refs.label, job.label);
  setTitle(refs.label, job.label);
  const elapsed = Math.max(0, now - job.startedAt);
  setText(refs.time, formatElapsed(elapsed));
  setAttr(refs.time, 'datetime', new Date(job.startedAt).toISOString());
  setTitle(refs.time, tr('Rodando há {0} (desde {1})', [formatDuration(elapsed), formatClock(job.startedAt)]));
  setText(refs.badge, shellKindLabel(job));
  setVariant(refs.badge, 'ui-shell__badge--', shellKindVariant(job));
  setText(refs.since, tr('desde {0}', [formatClock(job.startedAt, false)]));
  setTitle(refs.since, tr('Iniciado em {0} · id {1}', [formatDateTime(job.startedAt), job.id]));
  setHidden(refs.details, !job.command);
  setText(refs.command, job.command ?? '');
  setAttr(item, 'aria-label', tr('{0}, {1}, rodando há {2}', [job.label, shellKindLabel(job), formatDuration(elapsed)]));
}
