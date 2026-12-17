// Pure text and color rules of the overlay (tool badge, wait text, lift of the head icons, rationing).
import { tr } from '../../../../../shared/i18n.module';
import type { Character } from '../../sim/character.module';
import { STORM_LIFT } from '../../sim/shell.module';
import type { Sim } from '../../sim/sim.module';
import { CODEX_BADGE } from './style.data';

/** Height (world px) of the icons over a head that bubbles and labels rise above. */
const HEAD_ICON_LIFT = 13;
/** Weights of the red, green and blue channels in the relative luminance. */
const LUMA = { red: 0.2126, green: 0.7152, blue: 0.0722 } as const;

/** Tool badge of the label: "CODEX" on Codex; Claude Code and OpenCode have none. */
export function toolBadge(provider: string | undefined): string | undefined {
  return provider === 'codex' ? CODEX_BADGE : undefined;
}

/** Relative luminance of a hex color (0..1); 0.5 when it is not a hex color. */
export function luminance(hex: string): number {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!match) return 0.5;
  const value = parseInt(match[1], 16);
  return (LUMA.red * ((value >> 16) & 255) + LUMA.green * ((value >> 8) & 255) + LUMA.blue * (value & 255)) / 255;
}

/** Height (world px) taken by the icons over the head: bubbles and labels rise to avoid covering them. */
export function headIconLift(character: Pick<Character, 'mode' | 'icon'>): number {
  if (character.icon === 'storm') return HEAD_ICON_LIFT + STORM_LIFT;
  return character.mode === 'wait' || character.mode === 'shell' || character.icon ? HEAD_ICON_LIFT : 0;
}

/** Icon lift counting the "!" bubble of whoever saw the CI fail (see github-fx.component). */
export function iconLift(sim: Sim, character: Character): number {
  const lift = headIconLift(character);
  return sim.roomFx.active.size && sim.roomFx.alarmOwner(character.id, sim.now) ? Math.max(lift, HEAD_ICON_LIFT) : lift;
}

/** Text of the wait bubble: only the reason (the yellow and the hand already say "needs you"). */
export function waitBubbleText(waitingFor: string | undefined): string {
  const why = (waitingFor ?? '').trim().replace(/^precisa de você:?\s*/i, '');
  return why ? why.charAt(0).toUpperCase() + why.slice(1) : tr('Responder no terminal');
}

/** Icon of a speech when it becomes a chip (overview): the first emoji of the sentence, or a speech balloon. */
export function sayIcon(text: string): string {
  const match = /\p{Extended_Pictographic}(?:️)?/u.exec(text);
  return match ? match[0] : '💬';
}

/** Badge of the visitor's label (Visit scene), in place of "SUB". */
export function visitorBadge(): string {
  return tr('visitante').toLocaleUpperCase();
}

/** One rationing candidate: the area it stands in, its priority and when it last changed. */
export interface RationItem {
  room: string;
  prio: number;
  changedAt: number;
}

/**
 * Rationing of the activity bubbles in the overview: keeps the text of the `perRoom` newest of each area (up to `total`
 * on screen); the others become only the icon. Returns the indexes (in the received list) that keep their text.
 */
export function rationBubbles(items: readonly RationItem[], perRoom: number, total: number): Set<number> {
  const order = items
    .map((_, i) => i)
    .sort((first, second) => items[second].prio - items[first].prio || items[second].changedAt - items[first].changedAt);
  const keep = new Set<number>();
  const byRoom = new Map<string, number>();
  for (const i of order) {
    if (keep.size >= total) break;
    const count = byRoom.get(items[i].room) ?? 0;
    if (count >= perRoom) continue;
    byRoom.set(items[i].room, count + 1);
    keep.add(i);
  }
  return keep;
}
