// Plans that end a character's stay: going out through the elevator (turning the light off on the way) and a subagent
// delivering its result to the main agent.
import { tr } from '../../../../shared/i18n.module';
import { FOOT_DX, FOOT_DY, TILE } from '../constants.data';
import { isLastInRoom } from './behavior.module';
import { facing, type Character } from './character.module';
import { besideTile, pickElevator } from './sim-placement.module';
import { physicallyInside, releaseClaim, switchClaimValid } from './sim-occupancy.module';
import { pushLeave } from './sim-temp.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** The way to the elevator ends this fraction of the way between the tile center and the elevator spot, a bit above it. */
const ELEVATOR_APPROACH_FRACTION = 0.5;
const ELEVATOR_APPROACH_LIFT = 2;
/** Waiting at the switch before turning off the light: minimum and maximum (ms). */
const LIGHTS_OFF_WAIT = { min: 250, max: 9000 };
/** Delivery: chance of carrying papers (otherwise a box), talking time and the lifetimes of the bubble and icons (ms). */
const PAPERS_CHANCE = 0.5;
const DELIVERY_TALK_MS = 2700;
const DELIVERY_BUBBLE_MS = 3000;
const DELIVERY_ICON_MS = 2800;
const PARENT_HEART_CHANCE = 0.5;

/** Steps to turn the room light off when the character is the last one to leave. */
function lightsOffSteps(sim: Sim, character: Character, steps: Step[]): void {
  const room = sim.rooms.get(character.roomId);
  if (!room || !room.present || !room.lightOn || switchClaimValid(sim, room) || !isLastInRoom(room.id, character.id, sim.chars.values()))
    return;
  const switchSpot = room.layout.spots.find((spot) => spot.kind === 'switch');
  if (!switchSpot) return;
  room.switchClaim = character.id;
  steps.push(
    { t: 'go', tx: switchSpot.tx, ty: switchSpot.ty, fx: switchSpot.x, fy: switchSpot.y, dir: switchSpot.dir },
    {
      t: 'until',
      cond: () => physicallyInside(sim, room, character.id) === 0,
      minMs: LIGHTS_OFF_WAIT.min,
      maxMs: LIGHTS_OFF_WAIT.max,
      dir: switchSpot.dir,
    },
    { t: 'switch', room: room.id, on: false, phase: 0, onlyIfLast: true },
    { t: 'do', fn: () => releaseClaim(room, character) },
  );
}

/** Leaves the building: gives up every reservation, turns the light off if last, and takes the elevator. */
export function planLeave(sim: Sim, character: Character, now: number): boolean {
  character.leaving = true;
  character.arriving = false;
  sim.spots.releaseAll(character.id);
  character.homeSpot = null;
  character.tempSpots.length = 0;
  if (character.gathering) sim.social.leave(character, now);
  const steps: Step[] = [];
  pushLeave(character, steps);
  lightsOffSteps(sim, character, steps);
  const elevator = pickElevator(sim, character);
  const spot = sim.spots.get(elevator.spotId)!;
  const centerX = spot.tx * TILE + FOOT_DX;
  steps.push({
    t: 'go',
    tx: spot.tx,
    ty: spot.ty,
    fx: centerX + (spot.x - centerX) * ELEVATOR_APPROACH_FRACTION,
    fy: spot.ty * TILE + FOOT_DY - ELEVATOR_APPROACH_LIFT,
    dir: 'up',
  });
  steps.push({ t: 'elevIn', elev: elevator.index, phase: 0 }, { t: 'remove' });
  character.queue.push(...steps);
  return true;
}

/** The handover moment: the subagent turns to its parent, shows the package and the parent reacts. */
function handOver(sim: Sim, character: Character, parent: Character, title: string): void {
  character.dir = facing(character.x, character.y, parent.x, parent.y);
  character.showBubble('📦', tr('Entregando: {0}', [title]), DELIVERY_BUBBLE_MS, sim.now);
  character.setIcon('box', DELIVERY_ICON_MS, sim.now);
  parent.setIcon(parent.rng() < PARENT_HEART_CHANCE ? 'heart' : 'check', DELIVERY_ICON_MS, sim.now);
}

/** A finished subagent walks to its parent, hands the result over and leaves. */
export function planDeliver(sim: Sim, character: Character, now: number): boolean {
  const parent = character.info.parentId ? sim.chars.get(character.info.parentId) : undefined;
  if (!parent || parent.leaving || parent.gone) {
    character.delivered = true;
    character.mode = 'leave';
    return planLeave(sim, character, now);
  }
  const target = besideTile(sim, parent, character);
  const steps: Step[] = [];
  pushLeave(character, steps);
  const held = character.rng() < PAPERS_CHANCE ? 'papers' : 'box';
  const title = character.info.title ?? tr('resultado');
  steps.push(
    { t: 'go', tx: target.x, ty: target.y, held },
    { t: 'do', fn: () => handOver(sim, character, parent, title) },
    { t: 'act', pose: 'talk', held, ms: DELIVERY_TALK_MS },
    {
      t: 'do',
      fn: () => {
        character.delivered = true;
        character.mode = 'leave';
        sim.social.delivered(character, sim.now);
      },
    },
  );
  character.queue.push(...steps);
  return true;
}
