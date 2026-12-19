// "Waiting for the shell" box (with the wait phase) and the list of running commands in the agent view.
import type { ShellJob } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { section } from './parts.component';
import { createShellItem, updateShellItem } from './shell-item.component';
import { h, KeyedList, setHidden, setText, setTitle } from '../dom.component';
import { formatDuration } from '../format.module';
import { ICONS } from '../icons/icons.module';
import { shellBoxText, shellStage, type ShellWait } from '../model.module';
import { tr } from '../../../../shared/i18n.module';

const MIN_NEXT_PHASE_MS = 1_000;

/** What one render of the shell area needs. */
export interface ShellView {
  /** The shell wait the agent is in, or null. */
  wait: ShellWait | null;
  /** The commands to list. */
  jobs: readonly ShellJob[];
  now: number;
}

/** The shell wait box and the running-commands section. */
export class ShellWaitArea {
  /** The nodes the view places, in order: the box and the section. */
  readonly nodes: HTMLElement[];
  private readonly box: HTMLElement;
  private readonly text = h('p', { class: 'ui-alert__text' });
  private readonly mood = h('span', { class: 'ui-shell-mood__text' });
  private readonly next = h('span', { class: 'ui-shell-mood__next' });
  private readonly sectionEl: ReturnType<typeof section>;
  private readonly shells: KeyedList<ShellJob>;

  constructor(ctx: UiContext) {
    const icon = h('span', { class: 'ui-alert__icon ui-hourglass', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.hourglass;
    this.box = h(
      'div',
      { class: 'ui-alert ui-alert--shell', hidden: true },
      icon,
      h(
        'div',
        {},
        h('strong', { class: 'ui-alert__title', text: tr('Esperando o shell') }),
        this.text,
        h('p', { class: 'ui-shell-mood' }, this.mood, this.next),
      ),
    );
    const list = h('ul', { class: 'ui-shells' });
    this.sectionEl = section(tr('Shells rodando'), list);
    this.shells = new KeyedList<ShellJob>(list, {
      key: (job) => job.id,
      create: createShellItem,
      update: (item, job) => updateShellItem(item, job, ctx.now()),
    });
    this.nodes = [this.box, this.sectionEl.el];
  }

  /** Forgets the listed commands (another agent was selected). */
  clear(): void {
    this.shells.clear();
  }

  /** Redraws the box and the list. */
  render(view: ShellView): void {
    const { wait, jobs, now } = view;
    setHidden(this.box, !wait);
    if (wait) this.renderWait(wait, now);
    setHidden(this.sectionEl.el, jobs.length === 0);
    setText(this.sectionEl.extra, jobs.length > 1 ? String(jobs.length) : '');
    this.shells.sync([...jobs]);
  }

  private renderWait(wait: ShellWait, now: number): void {
    setText(this.text, shellBoxText(wait));
    const stage = shellStage(now - wait.since);
    setText(this.mood, `${stage.emoji} ${stage.text}`);
    setText(this.next, stage.nextIn !== null ? tr('Próxima fase em {0}', [formatDuration(Math.max(MIN_NEXT_PHASE_MS, stage.nextIn))]) : '');
    setHidden(this.next, stage.nextIn === null);
    setTitle(this.next, tr('Quanto falta para o personagem mudar o que faz enquanto espera (veja a Ajuda)'));
  }
}
