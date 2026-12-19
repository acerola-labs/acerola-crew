// The pieces the top bar is made of: brand mark, connection pill, demo badge, counters and the control buttons.
import type { UiContext } from '../context.type';
import { h, iconButton } from '../dom.component';
import { FALLBACK_MARK, ICONS } from '../icons/icons.module';
import { SpawnPanel } from '../spawn/spawn.component';
import { TIMELAPSE_ICONS } from '../timelapse/icons.data';
import type { CounterDefinition } from './counters.data';
import { tr } from '../../../../shared/i18n.module';

/** A custom logo wider than this is drawn smooth, without jagged edges (the pixel-art mark is at most this wide). */
const SMOOTH_LOGO_MIN_WIDTH = 128;
const BRAND_LOGO_SIZE = 32;

/** The three elements of a counter. */
export interface CounterRefs {
  el: HTMLElement;
  value: HTMLElement;
  label: HTMLElement;
}

/** Brand mark: uses the project's logo if there is one; otherwise, the pixel building. */
export function createBrandMark(): HTMLElement {
  const mark = h('span', { class: 'ui-brand__mark' });
  const logo = h('img', {
    attrs: {
      src: '/assets/brand/logo-mark.png',
      srcset: '/assets/brand/logo-mark@4x.png 4x',
      alt: '',
      width: BRAND_LOGO_SIZE,
      height: BRAND_LOGO_SIZE,
      draggable: 'false',
    },
  });
  logo.addEventListener('error', () => {
    mark.innerHTML = FALLBACK_MARK;
  });
  // Custom logo (larger than the 4x pixel-art mark): smooth drawing, without jagged edges.
  logo.addEventListener('load', () => logo.classList.toggle('is-smooth', logo.naturalWidth > SMOOTH_LOGO_MIN_WIDTH));
  mark.append(logo);
  return mark;
}

/** The connection pill (dot and text). */
export function createConnectionPill(): { pill: HTMLElement; text: HTMLElement } {
  const text = h('span', { class: 'ui-pill__text' });
  const pill = h(
    'span',
    { class: 'ui-pill', role: 'status', attrs: { 'aria-live': 'polite' } },
    h('span', { class: 'ui-pill__dot' }),
    text,
  );
  return { pill, text };
}

/** The demo-mode badge, hidden until the demo agents are on. */
export function createDemoBadge(): HTMLElement {
  return h('span', {
    class: 'ui-demo-badge',
    text: tr('Demonstração'),
    title: tr('Agentes de demonstração ligados (desligue em Configurações)'),
    hidden: true,
  });
}

/** One fixed counter; the "needs you" one is a button that goes to the first agent waiting. */
export function createCounter(definition: CounterDefinition, onWaitingClick: () => void): CounterRefs {
  const value = h('span', { class: 'ui-counter__value', text: '0' });
  const label = h('span', { class: 'ui-counter__label', text: definition.plural });
  if (definition.key !== 'waiting') {
    const element = h('div', { class: `ui-counter ui-counter--${definition.key}`, title: definition.hint }, value, label);
    return { el: element, value, label };
  }
  // On small screens the label goes away and the raised hand stays.
  const icon = h('span', { class: 'ui-counter__icon', attrs: { 'aria-hidden': 'true' } });
  icon.innerHTML = ICONS.hand;
  const title = tr('{0}. Clique para ir até o primeiro.', [definition.hint]);
  const props = { class: 'ui-counter ui-counter--waiting', type: 'button', title, on: { click: onWaitingClick } };
  return { el: h('button', props, icon, value, label), value, label };
}

/** "⏳ N shells": between the sub-agents and "needs you"; it goes away when no shell is running. */
export function createShellsCounter(onClick: () => void): CounterRefs {
  const icon = h('span', { class: 'ui-counter__icon ui-hourglass', attrs: { 'aria-hidden': 'true' } });
  icon.innerHTML = ICONS.hourglass;
  const value = h('span', { class: 'ui-counter__value', text: '0' });
  const label = h('span', { class: 'ui-counter__label', text: 'shells' });
  const button = h(
    'button',
    { class: 'ui-counter ui-counter--shells', type: 'button', hidden: true, on: { click: onClick } },
    icon,
    h('span', { class: 'ui-counter__stack' }, value, label),
  );
  return { el: button, value, label };
}

/** The control buttons of the bar; the spawn window goes under the root as soon as its button exists. */
export interface TopbarButtons {
  sidebarBtn: HTMLButtonElement;
  feedBtn: HTMLButtonElement;
  timelapseBtn: HTMLButtonElement;
  settingsBtn: HTMLButtonElement;
  spawnBtn: HTMLButtonElement;
  spawnPanel: SpawnPanel;
}

/** Builds the sidebar, feed, timelapse, settings and "new agent" buttons (in this order). */
export function createTopbarButtons(ctx: UiContext): TopbarButtons {
  const sidebarBtn = iconButton(ICONS.sidebar, tr('Painel lateral ( [ )'), () => ctx.togglePanel('sidebar'), 'ui-btn-sidebar');
  const feedBtn = iconButton(ICONS.feed, tr('Feed de atividade ( ] )'), () => ctx.togglePanel('feed'), 'ui-btn-feed');
  const timelapseBtn = iconButton(
    TIMELAPSE_ICONS.timelapse,
    tr('Timelapse: reproduzir o dia (L)'),
    () => ctx.toggleTimelapse(),
    'ui-btn-timelapse',
  );
  const settingsBtn = iconButton(ICONS.settings, tr('Configurações'), () => ctx.toggleSettings());
  settingsBtn.setAttribute('aria-haspopup', 'dialog');
  const spawnPanel = new SpawnPanel(ctx);
  ctx.root.append(spawnPanel.el);
  const spawnBtn = iconButton(
    ICONS.newAgent,
    tr('Novo agente: começa uma sessão do Claude Code no computador'),
    () => spawnPanel.toggle(spawnBtn),
    'ui-btn-spawn',
  );
  spawnBtn.setAttribute('aria-haspopup', 'dialog');
  spawnBtn.hidden = true;
  return { sidebarBtn, feedBtn, timelapseBtn, settingsBtn, spawnBtn, spawnPanel };
}
