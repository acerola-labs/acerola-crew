// Camera, time of day, gatherings, wallets and room-effect scenarios of the world debug API.
import { TILE } from '../art/api.type';
import { findRoom, now } from './debug-context.util';
import type { DebugContext, WorldDebug } from './debug.type';

/** Default zoom when centering on a room. */
const ROOM_ZOOM = 2.5;
/** How long a forced party lasts (ms). */
const PARTY_MS = 12_000;
/** How long a forced alarm lasts (ms): effectively until turned off. */
const ALARM_MS = 3_600_000;

/** Detaches the camera from any follow target and stops its motion before a debug move. */
function takeCamera(ctx: DebugContext): void {
  ctx.onCameraMoved();
  ctx.camera.follow = null;
  ctx.camera.stop();
}

/** Centers the camera on a point (in tiles), optionally changing the zoom. */
function centerOn(ctx: DebugContext, tileX: number, tileY: number, zoom: number | undefined): void {
  takeCamera(ctx);
  ctx.camera.x = tileX * TILE;
  ctx.camera.y = tileY * TILE;
  if (zoom) ctx.camera.zoom = zoom;
  ctx.camera.clamp();
}

/** The camera-related methods of the debug API. */
function createCameraDebug(ctx: DebugContext): Pick<WorldDebug, 'setHour' | 'lookAt' | 'lookAtRoom'> {
  return {
    setHour: (hour) => {
      ctx.renderer.hourOverride = hour;
    },

    lookAt: (tileX, tileY, zoom) => centerOn(ctx, tileX, tileY, zoom),

    lookAtRoom: (idOrName, zoom = ROOM_ZOOM) => {
      const room = findRoom(ctx, idOrName);
      if (!room) return;
      const rect = room.layout.rect;
      centerOn(ctx, rect.x + rect.w / 2, rect.y + rect.h / 2, zoom);
    },
  };
}

/** The gathering and wallet methods of the debug API. */
function createSocialDebug(ctx: DebugContext): Pick<WorldDebug, 'fastForward' | 'wanderNow' | 'socialize' | 'gatherings' | 'coins'> {
  const sim = ctx.sim;
  return {
    fastForward: () => sim.fastForward(now()),

    wanderNow: () => {
      for (const character of sim.chars.values()) character.nextOutingAt = 1;
    },

    socialize: (kind, ids) => {
      sim.fastForward(now());
      return sim.social.force(kind, now(), ids);
    },

    gatherings: () =>
      [...sim.social.gatherings].map((gathering) => ({
        kind: gathering.kind,
        phase: gathering.phase,
        program: gathering.program,
        bet: gathering.bet,
        score: gathering.score,
        members: gathering.members.map((member) => ({
          name: sim.chars.get(member.id)?.info.name ?? member.id,
          role: member.role,
          arrived: member.arrived,
          left: member.left,
          pose: member.pose,
        })),
      })),

    coins: (id, delta) => {
      const wallet = sim.social.wallets.get(id);
      if (!wallet) return 0;
      if (delta > 0) sim.social.wallets.credit(id, delta, '🛠️', 'Ajuste (depuração)', now());
      else wallet.coins = Math.max(0, wallet.coins + delta);
      return wallet.coins;
    },
  };
}

/** The room-effect method of the debug API. */
function createEffectDebug(ctx: DebugContext): Pick<WorldDebug, 'roomEffect'> {
  return {
    roomEffect: (idOrName, kind, opts = {}) => {
      const room = findRoom(ctx, idOrName);
      if (!room) return;
      if (!kind) {
        ctx.sim.roomFx.active.delete(room.id);
        return;
      }
      const startedAt = now();
      const text = opts.text ?? (kind === 'party' ? 'PR #12 mergeado!' : 'CI falhou (main)');
      const agentId =
        opts.agentId ?? [...ctx.sim.chars.values()].find((character) => character.roomId === room.id && !character.leaving)?.id;
      const end = startedAt + (kind === 'party' ? PARTY_MS : ALARM_MS);
      ctx.sim.roomFx.active.set(room.id, {
        roomId: room.id,
        kind,
        text,
        agentId,
        key: startedAt,
        start: startedAt,
        end,
        cheered: new Set(),
        sticky: true,
      });
    },
  };
}

/** The camera, time, gathering, wallet and room-effect methods of the debug API. */
export function createWorldDebug(
  ctx: DebugContext,
): Omit<
  WorldDebug,
  | 'state'
  | 'spawnSession'
  | 'setStatus'
  | 'endSession'
  | 'closeSession'
  | 'closeRoom'
  | 'reset'
  | 'setShells'
  | 'ageShells'
  | 'finishShell'
  | 'sim'
  | 'camera'
> {
  return { ...createCameraDebug(ctx), ...createSocialDebug(ctx), ...createEffectDebug(ctx) };
}
