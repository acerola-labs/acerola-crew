// Types of the world debug API (console: `crew.world.debug`).
import type { AgentStatus, ShellJob } from '../../../../shared/types.type';
import type { Camera } from '../camera/camera.module';
import type { Renderer } from '../render/renderer.component';
import type { Sim } from '../sim/sim.module';
import type { GatherKind } from '../social/gathering/gathering.module';

/** A shell for the debug scenarios: optional ShellJob fields + a relative age. */
export interface ShellJobInput extends Partial<ShellJob> {
  /** How many minutes ago the command started (ignored if `startedAt` is given). */
  ageMinutes?: number;
  /** How many seconds ago the command started (added to `ageMinutes`). */
  ageSeconds?: number;
}

/** Shells a simulated session starts out waiting on. */
export interface SpawnShellOptions {
  label?: string;
  command?: string;
  ageMinutes?: number;
  count?: number;
  background?: boolean;
  kind?: 'shell' | 'monitor';
}

/** Options of a simulated session. */
export interface SpawnOptions {
  /** Project (room) name. Default: a new name; if the room exists, it is reused. */
  project?: string;
  /** Agent name. */
  name?: string;
  /** Account id (AccountInfo.id). */
  account?: string;
  /** Starting status. */
  status?: AgentStatus;
  /** How many subagents (working) to launch along with it. */
  subs?: number;
  /**
   * Starts already waiting on shell(s): status 'shell' (or 'working' with `background: false`, a
   * long foreground command). `count` > 1 creates several (the "xN" of the hourglass).
   */
  shell?: SpawnShellOptions;
}

/** Options of `finishShell`. */
export interface FinishShellOptions {
  /** Finish every shell, not only the oldest. */
  all?: boolean;
  /** Status after the last background shell ends (default 'working'). */
  then?: AgentStatus;
}

/** Options of `roomEffect`. */
export interface RoomEffectOptions {
  text?: string;
  agentId?: string;
}

/** The debug API exposed on the console. */
export interface WorldDebug {
  /** State summary: rooms (phase, light) and characters (mode, step, position). */
  state(): unknown;
  /** Opens a simulated session (new room if needed). Returns the main agent's id. */
  spawnSession(opts?: SpawnOptions): string;
  /** Changes the status of a simulated session (e.g. 'waiting', 'idle') or of a simulated subagent. */
  setStatus(agentId: string, status: AgentStatus, waitingFor?: string): void;
  /** Ends a simulated session (the agent vanishes from the snapshot; subagents too). */
  endSession(agentId: string): void;
  /** Simulates the end of a real session (it leaves; if it is the last one, the light goes out). */
  closeSession(agentId: string): void;
  /** Simulates the end of all sessions of a room: everyone leaves and the room vanishes from the "snapshot". */
  closeRoom(roomId: string): void;
  /** Undoes the simulated closures and removes the simulated sessions. */
  reset(): void;
  /** Forces the hour of the day (0-24) for the day/night cycle; null goes back to local time. */
  setHour(hour: number | null): void;
  /** Centers the camera on a point (tiles) with optional zoom, without animation. */
  lookAt(tx: number, ty: number, zoom?: number): void;
  /** Centers the camera on a room (id or name). */
  lookAtRoom(idOrName: string, zoom?: number): void;
  /** Advances all behaviors to their destination (as when returning from a hidden tab). */
  fastForward(): void;
  /** Makes all idle characters go for a stroll now. */
  wanderNow(): void;
  /**
   * Starts a gathering now with whoever is idle/waiting on a shell (or with `ids`): everyone returns
   * to the desk at once and leaves together. Returns the participants' names or null.
   */
  socialize(kind: GatherKind, ids?: string[]): string[] | null;
  /** Gatherings in progress: kind, phase, participants, score and bet. */
  gatherings(): unknown;
  /** Adds (or removes) coins from an agent's wallet. Returns the balance. */
  coins(agentId: string, delta: number): number;
  /**
   * Sets the shells an agent waits on (simulated session or real agent; the real one stays overlaid
   * until reset()). Any in the background -> status 'shell'; only in the foreground -> 'working';
   * empty list -> 'idle' (if it was in 'shell').
   */
  setShells(agentId: string, jobs: ShellJobInput[]): void;
  /** Ages the shells (all sessions with shells, or just one agent) by `minutes` - to see the stages. */
  ageShells(minutes: number, agentId?: string): void;
  /**
   * Finishes the oldest shell (or all, `opts.all`) of an agent: records the 'ShellDone' Activity
   * (error on 'failed'/'killed'), which triggers the confetti or the rain. With no background shells
   * left, the status becomes `opts.then` (default 'working': the agent wakes up with the notification).
   */
  finishShell(agentId: string, result?: 'completed' | 'failed' | 'killed', opts?: FinishShellOptions): void;
  /**
   * Turns on the party (~12 s) or the alarm (until turned off with `null`) of a room (id or name), like a
   * GitHub event; `agentId` = the responsible one (star at the party, "!" bubble on the alarm).
   */
  roomEffect(idOrName: string, kind: 'party' | 'alarm' | null, opts?: RoomEffectOptions): void;
  readonly sim: Sim;
  readonly camera: Camera;
}

/** Shared state of the debug API: the world pieces it drives and the id counter. */
export interface DebugContext {
  sim: Sim;
  renderer: Renderer;
  camera: Camera;
  /** Called when the debug API moves the camera, so the world leaves its own camera follow. */
  onCameraMoved: () => void;
  /** Counter that makes ids and names unique across calls. */
  seq: number;
}
