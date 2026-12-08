// World debug API (console: `crew.world.debug`), used in visual tests to force scenarios:
// simulated sessions arriving/leaving, rooms closing, time of day, camera and the shell wait
// (shells running, ageing the wait, finishing with success/failure).
import { createWorldDebug } from './debug-world.module';
import { createSessionDebug } from './debug-sessions.module';
import { createShellDebug } from './debug-shells.module';
import type { DebugContext, WorldDebug } from './debug.type';
import type { Camera } from './camera.module';
import type { Renderer } from './render/renderer.component';
import type { Sim } from './sim/sim.module';

export type { FinishShellOptions, RoomEffectOptions, ShellJobInput, SpawnOptions, SpawnShellOptions, WorldDebug } from './debug.type';

/** Builds the debug API bound to a simulation, renderer and camera. */
export function createDebug(sim: Sim, renderer: Renderer, camera: Camera, onCameraMoved: () => void): WorldDebug {
  const ctx: DebugContext = { sim, renderer, camera, onCameraMoved, seq: 0 };
  return { ...createSessionDebug(ctx), ...createWorldDebug(ctx), ...createShellDebug(ctx), sim, camera };
}
