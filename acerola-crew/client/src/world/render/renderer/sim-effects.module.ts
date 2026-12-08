import type { Sim, WorldEffect } from '../../sim/sim.module';
import type { Particles } from '../particles.component';
import type { HeadInfo } from './head-registry.module';

/** An effect older than this (ms) is dropped without being shown. */
const EFFECT_MAX_AGE_MS = 1500;

/** Everything one effect needs to show itself: the head it belongs to, all the heads and the particle system. */
interface EffectTarget {
  head: HeadInfo;
  heads: ReadonlyMap<string, HeadInfo>;
  particles: Particles;
}

/** How each kind of effect shows itself. */
const SHOW_EFFECT: { [Kind in WorldEffect['kind']]: (effect: Extract<WorldEffect, { kind: Kind }>, target: EffectTarget) => void } = {
  confetti: (_effect, target) => target.particles.confetti(target.head.x, target.head.y - 4),
  sparkle: (_effect, target) => target.particles.sparkle(target.head.x, target.head.y + 4),
  coins: (effect, target) => {
    const winner = target.heads.get(effect.toId);
    if (winner && winner.visible) target.particles.coins(target.head.x, target.head.y + 2, winner.x, winner.y + 2);
  },
};

/** Shows one effect, whatever its kind. */
function showEffect(effect: WorldEffect, target: EffectTarget): void {
  const show = SHOW_EFFECT[effect.kind] as (effect: WorldEffect, target: EffectTarget) => void;
  show(effect, target);
}

/**
 * Effects asked for by the simulation: confetti (shell done) over whoever celebrates, coins flying from who lost the bet to who
 * won, and the sparkle of whoever got dressed up at the mirror. The list is emptied.
 */
export function drainEffects(request: { sim: Sim; heads: ReadonlyMap<string, HeadInfo>; particles: Particles; now: number }): void {
  const { sim, heads, particles, now } = request;
  const effects = sim.effects;
  for (const effect of effects) {
    const head = heads.get(effect.charId);
    if (!head || !head.visible || now - effect.at > EFFECT_MAX_AGE_MS) continue;
    showEffect(effect, { head, heads, particles });
  }
  effects.length = 0;
}
