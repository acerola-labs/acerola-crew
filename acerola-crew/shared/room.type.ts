// Protocol types about rooms (one per project) and their temporary effects. Pure code: no Node or DOM APIs.

/** One room of the office: a project, identified by its working folder. */
export interface RoomInfo {
  /** Stable key: the normalized cwd of the project. */
  id: string;
  /** Display name (basename of the cwd, disambiguated if repeated). */
  name: string;
  /** Full path of the project. */
  path: string;
  /**
   * Arrival order of the room, assigned by the server and stable while the room exists (a freed slot is only reused after a
   * cool-down). The client uses it only as an order: in the building, each room takes the first free spot and, when a spot
   * frees up between rooms, the farthest one moves into it (client/src/world/sim/sim.ts, compact). Spot on the client:
   * column = floor(spot / 2); even = north side of the hallway, odd = south side.
   */
  slot: number;
  /** Seed for deterministic colors/decoration. */
  seed: number;
  createdAt: number;
  /** Temporary visual effect in the room (GitHub events detected in the transcripts; see shared/github.module.ts). */
  effect?: RoomEffect;
}

/**
 * Temporary effect in a project room, triggered by a GitHub event seen live:
 * - party: celebration (PR opened or merged, release, green CI after an alarm); lasts ~12 s;
 * - alarm: red CI; lasts until a green CI in that room or expires in ~10 min.
 */
export interface RoomEffect {
  kind: 'party' | 'alarm';
  /** Short PT-BR banner. E.g. "PR #12 merged!", "CI failed (feat/x)" (in PT). */
  text: string;
  /** Start (epoch ms, server clock): a new effect has another `at`. */
  at: number;
  /** Expected end (epoch ms, server clock). */
  until: number;
  /** Responsible agent: who opened/merged (party) or who saw the CI fail (alarm, "!" balloon). */
  agentId?: string;
}
