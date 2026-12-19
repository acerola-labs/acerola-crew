// The visitor of the Visit scene (PLANO.md, section 8.4): my own character inside someone else's building. It arrives through
// the reception elevator wearing the visitor badge, walks with the keyboard (free movement, colliding with the building grid)
// or with a click (A* path) and never sits: seats count as walls for it. It stays out of `Sim.chars`: it does not come from
// the snapshot, takes no part in the social life, reserves no spot and neither turns lights on nor off. In v1 nobody else
// sees it (no step leaves here: the position in there does not go to the world server). Pure rules (no DOM).
import type { AgentInfo } from '../../../../shared/types.type';
import type { AppearanceParts } from '../../../../shared/appearance/appearance.module';
import { hash32 } from '../../../../shared/hash.util';
import { tr } from '../../../../shared/i18n.module';
import type { Dir } from '../../art/api.type';
import { TILE } from '../constants.data';
import { RECEPTION_ID } from '../layout/core/core.module';
import { BLOCKED, SEAT, type WalkGrid } from '../path/grid.module';
import { dirOf } from './character.module';

/** Id of the visitor (never an agent id: neither from the local office nor `world:`). */
export const VISITOR_ID = 'visita:eu';
/** Color of the visitor badge (lanyard and label seal). */
export const VISITOR_LANYARD = '#ff8a3d';
/** Distance (tiles) from an elevator front within which "Leave through the elevator (E)" shows up. */
export const EXIT_RADIUS = 1.6;

/** Where the keyboard sends the visitor: -1, 0 or 1 on each axis; `run` with Shift. */
export interface VisitorIntent {
  dx: number;
  dy: number;
  run: boolean;
}

/** The keyboard intent of a visitor that is standing still. */
export const NO_INTENT: Readonly<VisitorIntent> = { dx: 0, dy: 0, run: false };

/** My own world character (the scene's `me`), as a `Sim` agent just to be drawn. */
export function visitorInfo(profile: { name: string; look: 'f' | 'm'; parts?: AppearanceParts }, now: number): AgentInfo {
  return {
    id: VISITOR_ID,
    kind: 'main',
    provider: 'claude',
    roomId: RECEPTION_ID,
    name: profile.name,
    look: profile.look,
    ...(profile.parts && Object.keys(profile.parts).length ? { parts: profile.parts } : {}),
    role: tr('Visitante'),
    sessionId: VISITOR_ID,
    account: '',
    status: 'idle',
    recent: [],
    tasks: [],
    startedAt: now,
    lastEventAt: now,
    statusSince: now,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: hash32(`${VISITOR_ID}:${profile.name}`),
  };
}

/** Tile under the feet (world px). */
export function tileAt(x: number, y: number): { x: number; y: number } {
  return { x: Math.floor(x / TILE), y: Math.floor(y / TILE) };
}

/** Margins (px) around the feet that must be on free floor: the body does not enter walls or furniture. */
const HALF_W = 4;
const HEAD_REACH = 4;
const FOOT_REACH = 2;
/** Offsets (px) of the four body corners that must all be on free floor. */
const BODY_CORNERS = [
  [-HALF_W, -HEAD_REACH],
  [HALF_W, -HEAD_REACH],
  [-HALF_W, FOOT_REACH],
  [HALF_W, FOOT_REACH],
] as const;

/** Can the visitor stand with the feet at (x, y)? Free floor (seats count as walls: it does not sit). */
export function canStand(grid: WalkGrid, x: number, y: number): boolean {
  for (const [offsetX, offsetY] of BODY_CORNERS) {
    const tile = tileAt(x + offsetX, y + offsetY);
    const cell = grid.get(tile.x, tile.y);
    if (cell === BLOCKED || cell === SEAT) return false;
  }
  return true;
}

/** Position, facing and whether it moved, after one free keyboard step. */
interface FreeStepResult {
  x: number;
  y: number;
  dir: Dir;
  moved: boolean;
}

/**
 * One free keyboard step: walks `dist` px in the requested direction (diagonal normalized), one axis at a time so it
 * slides along walls. Returns the new position, the direction and whether it moved.
 */
export function stepFree(grid: WalkGrid, pos: { x: number; y: number; dir: Dir }, intent: VisitorIntent, dist: number): FreeStepResult {
  const dx = Math.sign(intent.dx);
  const dy = Math.sign(intent.dy);
  if (!dx && !dy) return { ...pos, moved: false };
  const scale = dx && dy ? Math.SQRT1_2 : 1;
  let { x, y } = pos;
  let moved = false;
  if (dx) {
    const nextX = x + dx * dist * scale;
    if (canStand(grid, nextX, y)) {
      x = nextX;
      moved = true;
    }
  }
  if (dy) {
    const nextY = y + dy * dist * scale;
    if (canStand(grid, x, nextY)) {
      y = nextY;
      moved = true;
    }
  }
  return { x, y, dir: dirOf(dx, dy, pos.dir), moved };
}
