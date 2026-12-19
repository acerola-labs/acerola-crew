// "Technical details" of the permission card: the technical summary, the tool name with its path and the preview (command/diff).
import type { PermissionRequestInfo } from '../../../../shared/types.type';
import { h, setHidden, setText, setTitle } from '../dom.component';
import { commandPreview, previewBlock } from './preview.component';
import { splitToolTitle } from '../terminal/terminal.component';
import { tr } from '../../../../shared/i18n.module';

/** What the details need to draw one request. */
export interface DetailsView {
  request: PermissionRequestInfo;
  /** The full request fetched from the server (with the input), when it has arrived. */
  detail: PermissionRequestInfo | null;
  /** The request is a question: the details are hidden. */
  ask: boolean;
  /** The technical summary line, shown inside only when the plain explanation is on top. */
  techText: string;
  hasPlain: boolean;
}

/** The collapsible details box. */
export class ToolDetails {
  /** The `<details>` element. */
  readonly el: HTMLDetailsElement;
  private readonly techWhat = h('p', { class: 'ui-perm__tech-what', hidden: true });
  private readonly tool = h('div', { class: 'ui-perm__tool' });
  private readonly preview = h('div', { class: 'ui-perm__preview' });

  constructor() {
    this.el = h(
      'details',
      { class: 'ui-perm__details is-flat' },
      h('summary', { class: 'ui-perm__details-summary', text: tr('Detalhes técnicos') }),
      this.techWhat,
      this.tool,
      this.preview,
    );
    this.el.open = true;
  }

  /** New request: the preview is rebuilt and the details start collapsed (open only when there is no plain explanation). */
  reset(hasPlain: boolean): void {
    this.el.open = !hasPlain;
    delete this.preview.dataset.id;
  }

  /** Redraws the details for the request. */
  render(view: DetailsView): void {
    const { ask, hasPlain, techText } = view;
    setHidden(this.techWhat, !hasPlain || ask);
    setText(this.techWhat, hasPlain ? techText : '');
    this.el.classList.toggle('is-flat', !hasPlain);
    setHidden(this.tool, ask);
    setHidden(this.preview, ask);
    setHidden(this.el, ask);
    if (!ask) this.renderTool(view);
  }

  private renderTool({ request, detail }: DetailsView): void {
    const full = detail?.id === request.id ? detail : request.input !== undefined ? request : null;
    const { name, args } = splitToolTitle(request.title);
    const shown = commandPreview(full) ? '' : args;
    if (this.tool.dataset.title !== `${request.title}|${shown}`) {
      this.tool.dataset.title = `${request.title}|${shown}`;
      this.tool.replaceChildren(h('strong', { text: name }), shown ? document.createTextNode(shown) : '');
    }
    setTitle(this.tool, request.title);
    const previewKey = `${request.id}:${full ? 'full' : 'short'}`;
    if (this.preview.dataset.id !== previewKey) {
      this.preview.dataset.id = previewKey;
      this.preview.replaceChildren(
        full ? (previewBlock(full) ?? '') : h('span', { class: 'ui-muted ui-small', text: tr('Carregando os detalhes…') }),
      );
    }
  }
}
