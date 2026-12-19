// "Meu dia" button of the top bar. The panel (ui/daystats.component.ts, with charts and the shared accumulator) lives in
// a separate chunk of the bundle and is only downloaded on the first open; with ?mock=1 it loads right at the start, so
// the local accumulator counts since the page opened.
import type { UiComponent, UiContext } from '../context.type';
import type { DayPanel } from './daystats.component';
import { iconButton } from '../dom.component';
import { tr } from '../../../../shared/i18n.module';

/** Columns of a chart in pixels (the same stroke as the other top bar icons). */
const DAY_ICON =
  '<svg class="ui-px-icon" width="20" height="20" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true" focusable="false">' +
  '<path fill="currentColor" d="M0 9h10v1H0zM1 5h2v4H1zM4 2h2v7H4zM7 4h2v5H7z"/></svg>';

/** The top bar button that opens the "Meu dia" panel, loading it on first use. */
export class DayLauncher implements UiComponent {
  readonly button: HTMLButtonElement;
  private panel: DayPanel | null = null;
  private loading: Promise<DayPanel> | null = null;

  /** `mount` puts the panel window into the interface when it is created. */
  constructor(
    private readonly ctx: UiContext,
    private readonly mount: (el: HTMLElement) => void,
  ) {
    this.button = iconButton(DAY_ICON, tr('Meu dia: para onde foi o tempo (M)'), () => this.toggle());
    this.button.setAttribute('aria-haspopup', 'dialog');
    if (ctx.store.mock) void this.load();
  }

  /** Opens the panel (loading it first if needed), or toggles it once loaded. */
  toggle(): void {
    if (this.panel) this.panel.toggle();
    else this.openAfterLoad();
  }

  /** Redraws the panel, if it was ever loaded. */
  render(): void {
    this.panel?.render();
  }

  /** Loads the panel and opens it; announces a failure to the user. */
  private openAfterLoad(): void {
    void this.load()
      .then((panel) => panel.open())
      .catch(() => this.ctx.announce(tr('Não foi possível abrir o painel Meu dia.')));
  }

  /** Downloads the panel chunk once and mounts it. */
  private load(): Promise<DayPanel> {
    this.loading ??= import('./daystats.component').then((module) => {
      const panel = new module.DayPanel(this.ctx, this.button);
      this.mount(panel.el);
      this.panel = panel;
      return panel;
    });
    // Failed (network dropped mid-download): the next attempt downloads again.
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }
}
