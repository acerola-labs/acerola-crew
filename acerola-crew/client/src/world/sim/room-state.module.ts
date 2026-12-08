// State of a project room in the world: life cycle (construction/dismantling) and light.
import type { RoomInfo } from '../../../../shared/types.type';
import type { RoomTheme } from '../../art/api.type';
import { BUILD_MS, DISMANTLE_MS } from '../constants.data';
import type { AreaLayout } from '../layout/types.type';
import { lightLevel, type RoomActivity } from './behavior.module';

/** Resting half-light of the room (above 0.3: the monitors stay lit). */
const REST_LIGHT = 0.6;
const REST_FADE_MS = 1_500;
/** How long ago the light counts as switched when a room starts lit (the transition is already over). */
const LIT_AGO_MS = 10_000;

/**
 * - building: construction animation;
 * - ready: room is finished;
 * - dismantling: dismantling animation;
 * - gone: dismantled (will be removed).
 */
export type RoomPhase = 'building' | 'ready' | 'dismantling' | 'gone';

/** Everything the world tracks about one room: its server info, theme, layout, phase, light and occupants' summary. */
export class RoomState {
  info: RoomInfo;
  /** Seed the theme and layout were generated with (fixed since creation, even if info.seed changes). */
  readonly seed: number;
  /** Slot in the building chosen by the client (no gaps; see Sim.compact). May differ from info.slot. */
  slot: number;
  theme: RoomTheme;
  layout: AreaLayout;
  phase: RoomPhase;
  phaseAt: number;
  listed = true;
  unlistedAt = 0;
  lightOn: boolean;
  lightAt = -1e9;
  /** Character in charge of the switch (turn on when arriving / off when leaving). */
  switchClaim: string | null = null;
  /** When all the dismantling conditions became true (0 = they are not). */
  readyToDismantleAt = 0;
  /** State of the room's agents (sign and half-light), updated by the world. */
  activity: RoomActivity = 'busy';
  restAt = -1e9;
  /** Accounts present (for the dots on the sign), updated by the world. */
  accounts: string[] = [];
  /** Kanban board items. */
  board: { status: 'pending' | 'in_progress' | 'completed' }[] = [];
  /** Increments when something of the static cache changes (name, theme). */
  version = 0;
  /**
   * Old address of a room that moved: it stays in place only until whoever was in it leaves, turns the light off and it
   * is dismantled. Nobody belongs to it and it does not show up in the snapshot.
   */
  ghost = false;

  // quality-allow: positional constructor used by the simulation and by tests; the seven values are all required
  constructor(info: RoomInfo, theme: RoomTheme, layout: AreaLayout, phase: RoomPhase, now: number, lit: boolean, slot: number) {
    this.info = info;
    this.seed = info.seed;
    this.slot = slot;
    this.theme = theme;
    this.layout = layout;
    this.phase = phase;
    this.phaseAt = now;
    this.lightOn = lit;
    if (lit) this.lightAt = now - LIT_AGO_MS;
  }

  get id(): string {
    return this.info.id;
  }

  /** Progress of the current phase animation (0..1). */
  progress(now: number): number {
    if (this.phase === 'building') return Math.min(1, (now - this.phaseAt) / BUILD_MS);
    if (this.phase === 'dismantling') return Math.min(1, (now - this.phaseAt) / DISMANTLE_MS);
    if (this.phase === 'ready') return 1;
    return 0;
  }

  /** Takes up grid space (walkable) and is drawn. */
  get present(): boolean {
    return this.phase === 'building' || this.phase === 'ready' || this.phase === 'dismantling';
  }

  setPhase(phase: RoomPhase, now: number): void {
    this.phase = phase;
    this.phaseAt = now;
  }

  /** Reverts a dismantling in progress back to construction, continuing from the equivalent visual point. */
  rebuild(now: number): void {
    if (this.phase === 'dismantling') {
      const progress = this.progress(now);
      this.phase = 'building';
      this.phaseAt = now - (1 - progress) * BUILD_MS;
    } else if (this.phase === 'gone') {
      this.setPhase('building', now);
    }
  }

  setLight(lit: boolean, now: number): void {
    if (this.lightOn === lit) return;
    this.lightOn = lit;
    this.lightAt = now;
  }

  setActivity(activity: RoomActivity, now: number): void {
    if (this.activity === activity) return;
    if ((activity === 'rest') !== (this.activity === 'rest')) this.restAt = now;
    this.activity = activity;
  }

  /** Room light: the switch's, dimmer (half-light) when everyone is idle. */
  light(now: number): number {
    const fade = Math.min(1, Math.max(0, (now - this.restAt) / REST_FADE_MS));
    const dim = this.activity === 'rest' ? 1 - (1 - REST_LIGHT) * fade : REST_LIGHT + (1 - REST_LIGHT) * fade;
    return lightLevel(this.lightOn, now - this.lightAt) * dim;
  }
}
