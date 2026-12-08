// Feeds the world: the store's snapshots go into the simulation, the art assets load in the background, and the text caches reset
// when a font finishes loading.
import { onlyProject } from '../../../shared/projects.util';
import { loadWorldAssets } from './assets.util';
import { rebaseSnapshot } from './playback.util';
import type { WorldState } from './world-state.type';

/** Applies the store's current snapshot (of the open project, if any) to the simulation. In the timelapse the snapshot's times go to the world clock. */
export function applyStoreSnapshot(state: WorldState): void {
  const full = state.store.snapshot;
  if (!full) return;
  const snapshot = state.project ? onlyProject(full, state.project) : full;
  try {
    if (state.playback) state.sim.applySnapshot(rebaseSnapshot(snapshot, state.worldNow - snapshot.serverTime), state.worldNow);
    else state.sim.applySnapshot(snapshot, Date.now());
  } catch (error) {
    console.error('[world] invalid snapshot ignored', error);
  }
}

/** Starts feeding the world. Returns the function that stops listening to the store. */
export function connectWorldData(state: WorldState): () => void {
  const stopListening = state.store.on('snapshot', () => applyStoreSnapshot(state));
  if (state.store.snapshot) applyStoreSnapshot(state);

  void loadWorldAssets(state.abort.signal).then((assets) => {
    if (!assets) return;
    state.assets = assets;
    state.renderer.setAssets(assets);
  });

  // Text measurements are cached: redo them when a font finishes loading.
  if (document.fonts) document.fonts.addEventListener?.('loadingdone', () => state.overlay.resetCaches(), { signal: state.abort.signal });
  return stopListening;
}
