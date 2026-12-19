// Shared types of the office simulation (`Sim`): effects, run mode, visit lights and the debug injections.
import type { AgentInfo, Provider, RoomInfo } from '../../../../shared/types.type';

/**
 * One-off visual effect the simulation asks the renderer for (drained every frame): confetti (shell finished), coins flying
 * from who lost the bet to who won, and sparkle (mirror).
 */
export type WorldEffect =
  | { kind: 'confetti'; charId: string; at: number }
  | { kind: 'coins'; charId: string; toId: string; at: number }
  | { kind: 'sparkle'; charId: string; at: number };

/** How the `Sim` runs (fixed at creation). */
export interface SimMode {
  /**
   * Visit to a world building (Visit scene): no time comes down from the world (the `statusSince` are "now", on entry), so
   * nothing that depends on how long ago something happened (popcorn, spins, cobweb, yawns and nap of whoever waits for a
   * shell, nap of whoever has been idle for a long time, balloon stopwatch); plus the visitor and the visit lights.
   */
  visit?: boolean;
}

/** Visit lights: 'away' (paused) turns everything off; 'discreet' lights the empty rooms; 'live' is the usual `Sim`. */
export type VisitLight = 'live' | 'discreet' | 'away';

/** Label data of an account of the snapshot (id -> color/letter/tool), for the name tags. */
export interface AccountLabel {
  short: string;
  color: string;
  name: string;
  provider?: Provider;
}

/** Rooms and agents injected by the debug tools, merged into every snapshot (simulated sessions). */
export interface DebugInjection {
  rooms: RoomInfo[];
  agents: AgentInfo[];
}
