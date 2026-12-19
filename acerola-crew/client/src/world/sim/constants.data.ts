// Tuning constants of the office simulation: reaction times, seat lists for outings and the fallback room theme.
import type { RoomTheme } from '../../art/api.type';
import type { SpotKind } from '../layout/types.type';

/** Duration of the celebration when a shell finishes. */
export const CHEER_MS = 2_200;
/** Duration of the sulk when a shell fails or is killed. */
export const SULK_MS = 4_000;
/** Most visual effects waiting for the renderer; the oldest is dropped beyond it. */
export const MAX_EFFECTS = 32;
/** Owner of the reservations of the spots of a ghost room (old address of a move). */
export const GHOST_OWNER = '@mudança';
/** Duration of the snap into / out of a spot. */
export const ENTER_MS = 180;
/** How long a character waits at the switch before the light really changes. */
export const SWITCH_PRESS_MS = 420;
/** How long a character stays at the switch before stepping away. */
export const SWITCH_DONE_MS = 700;
/** How long "ago" an instant light/phase change is dated (the transition is already over). */
export const SETTLED_AGO_MS = 10_000;

/** Theme used when the art module cannot make one for a room seed. */
export const FALLBACK_THEME: RoomTheme = {
  carpet: '#5b7fa6',
  carpet2: '#4f7093',
  wall: { base: '#e7e3db', trim: '#9b9184', pattern: 'plain' },
  accent: '#3f7fd8',
  deskVariant: 'wood',
  chairVariant: 'black',
};

/** Seats for a lounge break. */
export const LOUNGE_SEATS: SpotKind[] = ['sofa', 'armchair', 'beanbag'];
/** Where one can sit and use the phone. */
export const PHONE_SEATS: SpotKind[] = ['beanbag', 'sofa', 'armchair', 'cafe_seat', 'bench'];
/** Rest seats possible already at the initial load (hallway and bathroom benches are not). */
export const INITIAL_LOUNGE_SEATS: SpotKind[] = ['sofa', 'armchair', 'beanbag', 'cafe_seat'];
/** Fraction of the eligible idle characters that starts away from the desk. */
export const INITIAL_LOUNGE_SHARE = 0.15;
/** Only whoever has been idle for at least this long can start resting (whoever just stopped goes back soon). */
export const INITIAL_LOUNGE_MIN_IDLE_MS = 90_000;
/** Nobody goes out for a walk in the first seconds after the page opens. */
export const INITIAL_OUTING_DELAY_MS = 5_000;
/** Delay before a character is asked to plan again when nothing could be planned (ms). */
export const RETHINK_MS = 400;
