// The client app: store (data) -> world (canvas) -> UI (panels). Loaded by main.module.ts after the active language's
// dictionary, because several modules call tr() while loading.
import { loadAccess } from './net/access.module';
import { OfficeStore } from './net/store/store.component';
import { createWorld } from './world/create-world.module';
import { createUI } from './ui/create-ui.module';
import { loadPrefs, safeLocalStorage } from './ui/prefs.module';
import { setCoreLayout } from './world/constants.data';
import { getLocale, tr } from '../../shared/i18n.module';

/** Reloads the access rules whenever the connection (re)opens or drops after having been open: the server may have restarted. */
function reloadAccessOnReconnect(store: OfficeStore): void {
  let wasOpen = false;
  store.on('connection', (state) => {
    if (state === 'open') {
      if (wasOpen) void loadAccess();
      wasOpen = true;
    } else if (state === 'closed' && wasOpen) void loadAccess();
  });
}

/** Sets the page language and the meta description (screen readers and the browser spell checker follow the lang attribute). */
function describePage(): void {
  document.documentElement.lang = getLocale();
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute(
      'content',
      tr('Escritório virtual em pixel art que mostra, em tempo real, o que seus agentes do Claude Code estão fazendo.'),
    );
}

/** Builds the store, the world and the UI, and connects (after the access rules arrive, unless in mock mode). */
export function start(): void {
  // First of all: the world (desks) and the UI (preferences) read localStorage when they are created.
  // The core layout defines each room's column: it stays fixed until the page reloads.
  setCoreLayout(loadPrefs(safeLocalStorage()).coreLayout);
  describePage();

  const params = new URLSearchParams(location.search);
  const store = new OfficeStore({ mock: params.has('mock') });
  const worldCanvas = document.getElementById('world') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const world = createWorld(worldCanvas, store);
  createUI(uiRoot, store, world);
  // What this page may do arrives before the first snapshot (or gives up after a few seconds and the old rule stays).
  if (store.mock) store.connect();
  else {
    void loadAccess().finally(() => store.connect());
    // Reconnection (server restarted): the access may have changed.
    reloadAccessOnReconnect(store);
  }

  // Eases debugging from the browser console.
  Object.assign(window, { crew: { store, world } });
}
