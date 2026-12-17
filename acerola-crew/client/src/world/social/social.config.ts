// Tuning of the social life: how long things last and how many of them are kept.
import { tr } from '../../../../shared/i18n.module';
import { CAFE_ID, LOUNGE_ID, RECEPTION_ID, RESTROOM_ID } from '../layout/core/core.module';
import type { GatherKind } from './gathering/gathering.module';

/** Whoever waits for a shell only leaves the desk for a gathering after this (before that, popcorn at the desk). */
export const SHELL_SOCIAL_MIN_MS = 40_000;
/** Whoever does not reach the gathering place in this long gives up (the gathering happens without them or not at all). */
export const GATHER_TIMEOUT_MS = 35_000;
/** How long a speech bubble stays up. */
export const SAY_MS = 2_600;
/** How long a floating text ("+coin 10") stays up. */
export const FLOATER_MS = 1_900;
/** Floating texts kept at once. */
export const MAX_FLOATERS = 24;
/** Events kept for the feed. */
export const MAX_EVENTS = 40;
/** Color of the floating text of a gain. */
export const COIN_COLOR = '#ffd34d';
/** Color of the floating text of a loss. */
export const LOSS_COLOR = '#ff8a8a';
/** How often the wallets are saved. */
export const SAVE_INTERVAL_MS = 5_000;

/** Display name of the areas where gatherings happen (the event feed says where it happened). */
export const PLACES: Readonly<Record<string, string>> = {
  [LOUNGE_ID]: tr('Lounge'),
  [CAFE_ID]: tr('Copa'),
  [RECEPTION_ID]: tr('Recepção'),
  [RESTROOM_ID]: tr('Banheiros'),
};

/** What is lost or won in each game (ledger text: "Lost at rock-paper-scissors to Rafaela"). */
export const MATCH_WHAT: Partial<Record<GatherKind, string>> = {
  rps: tr('no jokenpô'),
  pingpong: tr('no pingue-pongue'),
  videogame: tr('no videogame'),
  arcade: tr('no fliperama'),
};
