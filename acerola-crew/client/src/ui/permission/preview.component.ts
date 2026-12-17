// Preview of the tool arguments in the permission card (command, diff, JSON, text), with the terminal's own classes.
import type { PermissionRequestInfo } from '../../../../shared/types.type';
import { h, setAttr, setText } from '../dom.component';
import { diffLineKind, moreLabel, previewText, showToolInput } from '../terminal/terminal.component';
import { tr } from '../../../../shared/i18n.module';

const PREVIEW_LINES = 12;

type PreviewRequest = Pick<PermissionRequestInfo, 'title' | 'input' | 'inputKind'>;

/** The whole command goes in the "$ …" box (it is what gets approved); the title shows only the tool name. */
export function commandPreview(request: Pick<PermissionRequestInfo, 'input' | 'inputKind'> | null): boolean {
  return !!request && request.inputKind === 'command' && !!request.input?.trim();
}

/** Writes the value into the box: plain text, or one colored line per diff line. */
function fillPreview(target: HTMLElement, value: string, kind: string): void {
  target.replaceChildren();
  if (kind !== 'diff') {
    target.textContent = value;
    return;
  }
  for (const line of value.split('\n')) target.append(h('span', { class: `ui-term__dl is-${diffLineKind(line)}`, text: line || ' ' }));
}

/** The "more / collapse" button that toggles between the head and the full text. */
function expandButton(body: HTMLElement, preview: ReturnType<typeof previewText>, kind: string): HTMLButtonElement {
  let open = false;
  const more = h('button', {
    class: 'ui-term__more',
    type: 'button',
    text: moreLabel(preview.hiddenLines),
    attrs: { 'aria-expanded': 'false' },
  });
  more.addEventListener('click', () => {
    open = !open;
    fillPreview(body, open ? preview.text : preview.head, kind);
    setText(more, open ? tr('recolher') : moreLabel(preview.hiddenLines));
    setAttr(more, 'aria-expanded', String(open));
  });
  return more;
}

/** Preview of the arguments (command, diff, JSON, text), or null when there is nothing to show. */
export function previewBlock(request: PreviewRequest): HTMLElement | null {
  if (!commandPreview(request) && !showToolInput(request)) return null;
  const kind = request.inputKind ?? 'text';
  const preview = previewText(request.input!.replace(/\s+$/, ''), PREVIEW_LINES);
  const body = h('div', { class: 'ui-term__pre' });
  fillPreview(body, preview.head, kind);
  const box = h('div', { class: `ui-term__in ui-term__in--${kind}` }, body);
  if (kind === 'command') box.prepend(h('span', { class: 'ui-term__dollar', text: '$', attrs: { 'aria-hidden': 'true' } }));
  if (preview.collapsed) box.append(expandButton(body, preview, kind));
  return box;
}
