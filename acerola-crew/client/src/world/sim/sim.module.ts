// Office simulation: reconciles snapshots of the server with the characters and rooms of the world, plans behaviors and runs
// the step queues every frame. `Sim` is the stable facade: it owns the state and delegates each responsibility to a module
// (snapshot, agents, rooms, layout, planning, outings, steps, poses, visit, fast-forward, frame loop).
import type { AgentInfo, OfficeSnapshot } from '../../../../shared/types.type';
import type { ArtModule } from '../../art/api.type';
import type { WorldOptions } from '../api.module';
import { assembleBuilding, type BuildingLayout } from '../layout/building.util';
import { columnsFor } from '../layout/geometry.util';
import type { SpotDef } from '../layout/types.type';
import { PathFinder } from '../path/astar.module';
import { PROGRAM_SEED } from '../social/gathering.module';
import { Social } from '../social/social.module';
import { browserStorage, type StorageLike } from '../social/wallet.module';
import type { Character } from './character.module';
import { Elevator } from './elevator.module';
import { RoomFxState } from './github.module';
import { RoomState } from './room-state.module';
import { isLongIdle } from './behavior.module';
import { MAX_EFFECTS } from './sim-constants.data';
import { fastForward } from './sim-fast-forward.module';
import { updateSim } from './sim-frame.module';
import { relayout } from './sim-layout.module';
import { busyTiles } from './sim-placement.module';
import { clearPlan, interrupt, interruptible } from './sim-plan.module';
import { occupants, physicallyInside } from './sim-occupancy.module';
import { moveRoom } from './sim-rooms.module';
import { applySnapshot } from './sim-snapshot.module';
import { pushHome, releaseTemp, reserveTemp, type CarriedItem } from './sim-temp.module';
import { applyVisitLight, setVisitor, visitorBusy, visitorElevator, visitorExit, visitorWalkTo } from './sim-visit.module';
import type { AccountLabel, DebugInjection, SimMode, VisitLight, WorldEffect } from './sim.type';
import { SpotRegistry } from './spots.module';
import type { Step } from './steps.type';
import { NO_INTENT, type VisitorIntent } from './visitor.module';

export { SHELL_DONE_TOOL } from './shell.module';
export type { SimMode, VisitLight, WorldEffect } from './sim.type';

/** The state of the office world and the public operations the UI, the social director and the tests use. */
export class Sim {
  readonly chars = new Map<string, Character>();
  readonly rooms = new Map<string, RoomState>();
  readonly spots = new SpotRegistry();
  readonly elevators: Elevator[] = [];
  building: BuildingLayout;
  readonly finder: PathFinder;
  /** Increments when the building changes (rooms appear/disappear, width). */
  layoutVersion = 0;
  now = 0;
  initialized = false;
  /** furnitureId -> until when the machine is in use (coffee machine brewing). */
  readonly machineUntil = new Map<string, number>();
  /** Busy stalls (furnitureId). */
  readonly stallBusy = new Set<string>();
  /** Social life: gatherings of the idle, personalities and wallets (social/social.ts). */
  readonly social: Social;
  /** Debug: agents forced offline and rooms forced to vanish from the snapshot. */
  readonly forcedOffline = new Set<string>();
  readonly hiddenRooms = new Set<string>();
  /** Agents dismissed by the user (ui/dismiss.ts; already with their subagents): they leave as if the session ended. */
  dismissed: ReadonlySet<string> = new Set();
  /** Rooms where everybody was dismissed: they go away too (otherwise a lit, empty room stays). */
  dismissedRooms = new Set<string>();
  /** Accounts of the snapshot (id -> color/letter/tool) for the name tags: the Codex gets a hollow chip and the seal. */
  accounts = new Map<string, AccountLabel>();
  /** Debug: extra rooms/agents merged into every snapshot (simulated sessions). */
  injected: DebugInjection = { rooms: [], agents: [] };
  /** Debug: fields overlaid on real agents of the snapshot (e.g. forced shells). */
  readonly agentPatches = new Map<string, Partial<AgentInfo>>();
  /** One-off effects (confetti) for the renderer to draw; the renderer empties the list. */
  readonly effects: WorldEffect[] = [];
  /** Party and alarm of the rooms (GitHub events; sim/github.ts). */
  readonly roomFx = new RoomFxState();
  /** The last snapshot applied (without debug overlays), to reapply it. */
  lastSnapshot: OfficeSnapshot | null = null;
  /** Since when there has been a free slot before the last room (0 = none). */
  gapSince = 0;
  /** Counter that gives each ghost room a unique id. */
  moveSeq = 0;
  /** The building could not shrink yet because somebody is in the strip that would vanish. */
  shrinkPending = false;
  nextHousekeeping = 0;
  /** Visit to a world building (SimMode.visit). */
  readonly visit: boolean;
  /** Visit: my character (outside `chars`: no snapshot, no social life, no reserved spot). */
  visitor: Character | null = null;
  /** Visit: where the keyboard sends the visitor. */
  visitorIntent: VisitorIntent = { ...NO_INTENT };
  /** Visit: the lights of the building (applied on every snapshot and every second). */
  visitLight: VisitLight = 'live';

  /** `storage` of the wallets: null = in memory only (the timelapse does not touch the real coins). */
  constructor(
    readonly art: ArtModule,
    readonly options: () => WorldOptions,
    storage: StorageLike | null = browserStorage(),
    mode: SimMode = {},
  ) {
    this.visit = !!mode.visit;
    this.social = new Social(this, storage);
    this.building = assembleBuilding(columnsFor([]), [], 0);
    this.finder = new PathFinder(this.building.grid);
    this.spots.setSpots(this.building.spots);
    for (const spot of this.spots.ofKind('elevator')) this.elevators.push(new Elevator(this.elevators.length, spot.id));
  }

  /** The character must not show up: dismissed by the user or forced by the debug tools. */
  away(id: string): boolean {
    return this.forcedOffline.has(id) || this.dismissed.has(id);
  }

  /**
   * Dismissed agents (ids already with their subagents; see ui/dismiss.ts). Whoever enters leaves the office through the
   * elevator and whoever leaves comes back at the next load; a room with nobody in sight goes away too.
   */
  setDismissed(ids: readonly string[]): void {
    const next = new Set(ids);
    if (next.size === this.dismissed.size && [...next].every((id) => this.dismissed.has(id))) return;
    this.dismissed = next;
    // the current snapshot, reapplied: whoever was dismissed leaves, whoever came back enters and the rooms follow
    if (this.lastSnapshot) this.applySnapshot(this.lastSnapshot, this.now);
  }

  applySnapshot(input: OfficeSnapshot, now: number): void {
    applySnapshot(this, input, now);
  }

  /** Reapplies the last snapshot (debug). */
  reapply(now: number): void {
    if (this.lastSnapshot) this.applySnapshot(this.lastSnapshot, now);
  }

  update(delta: number, now: number): void {
    updateSim(this, delta, now);
  }

  /** Advances everything instantly to the destinations (used when coming back from a hidden tab). */
  fastForward(now: number): void {
    fastForward(this, now);
  }

  /** Recomputes the building (width, grid, spots) from the rooms that are present. */
  relayout(force = false): void {
    relayout(this, force);
  }

  /** Moves the room to another slot, leaving a ghost room at the old address. */
  moveRoom(room: RoomState, slot: number, now: number): void {
    moveRoom(this, room, slot, now);
  }

  /** Characters associated with the room (not leaving) plus anyone physically inside it. */
  occupants(room: RoomState, except?: string): number {
    return occupants(this, room, except);
  }

  /** How many are physically inside the room rectangle. */
  physicallyInside(room: RoomState, except?: string): number {
    return physicallyInside(this, room, except);
  }

  /** Interrupts the current plan (respecting steps that must finish). */
  interrupt(character: Character): void {
    interrupt(this, character);
  }

  interruptible(step: Step): boolean {
    return interruptible(step);
  }

  /** Discards the queue (and leaves the gathering, if in one). */
  clearPlan(character: Character): void {
    clearPlan(this, character);
  }

  releaseTemp(character: Character): void {
    releaseTemp(this, character);
  }

  reserveTemp(character: Character, spot: SpotDef): boolean {
    return reserveTemp(this, character, spot);
  }

  /** Goes back to the desk at the end of an outing. */
  pushHome(character: Character, held: CarriedItem): void {
    pushHome(this, character, held);
  }

  /** Tiles (index y*w+x) where somebody is standing or is about to stand, except `first` and `second`. */
  busyTiles(first: string, second?: string): Set<number> {
    return busyTiles(this, first, second);
  }

  /** Idle for a long time (naps at the desk, does not always accept an invitation)? In a visit, never: the time did not come from the world. */
  longIdle(character: Character, now: number): boolean {
    return !this.visit && isLongIdle(character.info.status, character.info.statusSince, now);
  }

  /** The football play on the TV right now (so the crowd cheers together with the "GOAL" on the screen). */
  footballLance(time: number): { lance: number; progress: number; right: boolean; period: number; goalAt: number } | null {
    try {
      return this.art.footballLance?.(time, PROGRAM_SEED.futebol) ?? null;
    } catch {
      return null;
    }
  }

  /** Asks the renderer for a visual effect (confetti, coins, sparkle). */
  pushEffect(effect: WorldEffect): void {
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift();
    this.effects.push(effect);
  }

  /** The drawn characters: the agents and, in a visit, the visitor (last). */
  *people(): IterableIterator<Character> {
    yield* this.chars.values();
    if (this.visitor && !this.visitor.gone) yield this.visitor;
  }

  /** A drawn character by id (an agent or the visitor). */
  person(id: string): Character | undefined {
    return this.chars.get(id) ?? (this.visitor?.id === id ? this.visitor : undefined);
  }

  /** Visit: the visitor appears in the reception elevator and steps out to the hall (null removes the visitor). */
  setVisitor(info: AgentInfo | null, now: number): Character | null {
    return setVisitor(this, info, now);
  }

  /** The visitor is in the elevator (arriving or leaving): it neither walks nor leaves again. */
  get visitorBusy(): boolean {
    return visitorBusy(this);
  }

  /** Visit: the visitor walks to the tile (click; the keyboard cancels it). */
  visitorWalkTo(tileX: number, tileY: number, run = false): boolean {
    return visitorWalkTo(this, tileX, tileY, run);
  }

  /** The elevator near the visitor (within EXIT_RADIUS tiles of its front), or null: from there it leaves the building. */
  visitorElevator(): Elevator | null {
    return visitorElevator(this);
  }

  /** Visit: the visitor walks into the nearest elevator and vanishes; `done` runs when the door closes (the scene then calls `leave`). */
  visitorExit(done: () => void): boolean {
    return visitorExit(this, done);
  }

  /** Visit lights (see VisitLight). `instant`: no transition (entering the building). */
  applyVisitLight(now: number, instant = false): void {
    applyVisitLight(this, now, instant);
  }
}
