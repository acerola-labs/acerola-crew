// Interface of Crew (DOM panels over the office canvas).
// Receives the OfficeStore (data) and the WorldApi (canvas) and assembles: top bar with usage per account, sidebar, details
// drawer, feed, notices, settings, help and the loading/empty states.
// Incremental DOM: the snapshots (up to ~5/s) only mark the UI as "dirty"; everything is reconciled once per frame.
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/500.css';
import '@fontsource/pixelify-sans/600.css';
import '@fontsource/pixelify-sans/700.css';
import './theme/tokens.css';
import './theme/fonts.css';
import './styles.css';

import type { OfficeStore } from '../net/store.component';
import type { WorldApi } from '../world/api.module';
import { worldOptionsFrom } from './prefs.module';
import { UiContextImpl } from './ui-context.module';
import { wireEvents } from './ui-events.module';
import { buildParts } from './ui-parts.module';
import { UiRuntime } from './ui-runtime.module';

/** Builds the whole UI under `root` and starts rendering it. */
export function createUI(root: HTMLElement, store: OfficeStore, world: WorldApi): void {
  const runtime = new UiRuntime(root, store, world);
  const ctx = new UiContextImpl(runtime);
  buildParts(runtime, ctx);
  wireEvents(runtime, ctx);
  world.setOptions(worldOptionsFrom(runtime.state.prefs));
  runtime.applyLayout();
  runtime.loop.renderAll();
}
