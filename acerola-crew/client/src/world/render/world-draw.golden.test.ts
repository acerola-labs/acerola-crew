/// <reference types="node" />
// Regression net for the small world renderers (day cycle, build animations, furniture layers, particles, shell sprites,
// seasonal decoration). Each scenario is hashed (the exact call log of a fake canvas, or the serialized outputs of a pure
// function) and compared with world-draw.golden.json. Regenerate ON PURPOSE only:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/render/world-draw.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IconName } from '../../art/api.type';
import type { SeasonalTheme } from '../api.module';
import type { AreaLayout, ExteriorProp, WallSegment } from '../layout/types.type';
import { buildAnim, clamp01, easeInBack, easeOutBack, easeOutCubic, furnitureScale, sweepDelay } from './anim.module';
import * as daylight from './daylight.module';
import { isStaticProp, layerProps, overlaps, redrawSet, type DepthRect } from './furn-layer.util';
import { Particles } from './particles.component';
import { recordingContext, seededRandom, sha1, stubCanvasGlobals } from './recorder-canvas.util';
import * as seasonal from './seasonal/seasonal.component';
import { badgeText, countBadge, fallbackIcon } from './shell-sprites.component';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'world-draw.golden.json');

const range = (count: number, step: number, from = 0): number[] => Array.from({ length: count }, (_, i) => from + i * step);
/** Math.sin, Math.pow and friends may differ in the last digit between Node versions and platforms: round before hashing. */
const stable = (item: unknown): unknown => {
  if (typeof item !== 'number') return item;
  return Number.isFinite(item) ? Number(item.toFixed(9)) : String(item);
};

const hashOf = (value: unknown): string => sha1(JSON.stringify(value, (_key, item) => stable(item)));

function dayCycleScenario(): unknown {
  const hours = [...range(97, 0.25), -1, 24, 25.5, 47.9, Number.NaN, Number.POSITIVE_INFINITY, 6.1, 18.4];
  const ambients = hours.map((hour) => daylight.ambientAt(hour));
  const approached = ambients
    .slice(0, 40)
    .map((ambient, i) => [0, 0.2, 0.73, 1].map((k) => daylight.approachAmbient(ambient, ambients[(i * 7 + 3) % ambients.length], k)));
  const searches = [
    '?hora=21:30',
    '?hora=21h30',
    '?hora=21h',
    '?hora=21',
    '?hora=6:05',
    '?hora=24',
    '?hora=24:01',
    '?hora=25',
    '?hora=7:60',
    '?hora=x',
    '?outra=1',
    '',
    null,
    undefined,
    '?hora=%20 9 : 05 ',
  ];
  const modes = ['auto', 'day', 'night'] as const;
  const date = new Date(2026, 5, 1, 13, 7, 45);
  return {
    ambients,
    approached,
    phases: hours.map((hour) => daylight.phaseOf(hour)),
    beams: hours.map((hour) => daylight.sunbeamAt(hour)),
    neutral: ambients.map((ambient) => daylight.isNeutral(ambient)),
    distances: ambients.slice(0, 30).map((ambient, i) => daylight.ambientDistance(ambient, ambients[(i * 5 + 1) % ambients.length])),
    parsed: searches.map((search) => daylight.parseHourParam(search)),
    effective: modes.flatMap((mode) => [null, 3.5, Number.NaN, 30].map((override) => daylight.effectiveHour(mode, override, date))),
    modeOf: [
      { daylight: 'night' as const, dayNight: false },
      { dayNight: true },
      { dayNight: false },
      { daylight: 'x' as never, dayNight: true },
    ].map((options) => daylight.daylightModeOf(options)),
    mixed: [0, 0.3, 1, 2, -1].map((t) => daylight.mixRgb([10, 200, 33], [250, 3, 99], t)),
    css: daylight.rgbCss([1, 2, 3]),
    wrapped: hours.map((hour) => daylight.wrapHour(hour)),
    constants: [daylight.FIXED_DAY_HOUR, daylight.FIXED_NIGHT_HOUR, daylight.WHITE],
  };
}

function buildAnimationScenario(): unknown {
  const progress = range(41, 0.025, -0.05);
  const anims = ['building', 'dismantling', 'idle', ''].flatMap((phase) => progress.map((p) => buildAnim(phase, p)));
  const scales = anims.filter((_, i) => i % 3 === 0).flatMap((anim) => [0, 0.17, 0.5, 0.93, 1].map((order) => furnitureScale(anim, order)));
  return {
    anims,
    scales,
    eases: progress.map((t) => [clamp01(t), easeOutBack(t), easeInBack(t), easeOutCubic(t)]),
    delays: [0, 1, 4].flatMap((i) => [0, 2, 5].map((j) => sweepDelay(i, j, 7, 3))),
  };
}

function furnitureLayerScenario(): unknown {
  const kinds: ExteriorProp['kind'][] = ['tree', 'pine', 'bush', 'flowers', 'lamp', 'bench', 'rock', 'hedge', 'parasol', 'totem', 'paving'];
  const props = kinds.flatMap((kind, i) => [undefined, 2].map((whenRoom, j) => ({ kind, whenRoom, x: i * 9, y: j * 7 })));
  const rectOf = (prop: { x: number; y: number }) => ({ x: prop.x, y: prop.y, w: 12, h: 12 });
  const items: DepthRect[] = range(30, 1).map((n) => ({
    ay: (n * 7) % 31,
    x: (n * 13) % 50,
    y: (n * 5) % 40,
    w: 8 + (n % 5),
    h: 6 + (n % 7),
  }));
  items.sort((first, second) => first.ay - second.ay);
  const hits = range(8, 6).map((x) => ({ x, y: x / 2, w: 10, h: 9 }));
  const layered = layerProps(props, rectOf);
  return {
    isStatic: props.map((prop) => isStaticProp(prop)),
    layered: props.map((prop) => layered.has(prop)),
    overlap: hits.map((hit) => items.map((item) => overlaps(item, hit))),
    redraw: hits.flatMap((hit) => [0, 10, 20].map((depth) => redrawSet(items, hit, depth, []).map((item) => items.indexOf(item)))),
  };
}

function particleScenario(): string[] {
  vi.spyOn(Math, 'random').mockImplementation(seededRandom(1234));
  const log: string[] = [];
  const context = recordingContext(log, '', {});
  const particles = new Particles(60);
  particles.popcorn(10, 20);
  particles.confetti(50, 30, 25);
  particles.confettiFall(70, 5, 80);
  particles.rain(20, 4, 30);
  particles.coins(5, 5, 90, 60, 5);
  particles.sparkle(40, 40, 8);
  for (let step = 0; step < 40; step++) {
    particles.update(0.033 + (step % 3) * 0.02);
    particles.draw(context, 0, 0, 100, 80, step * 41);
    log.push(`count ${particles.count}`);
  }
  particles.clear();
  particles.confetti(0, 0, 100);
  log.push(`cap ${particles.cap} count ${particles.count}`);
  particles.draw(context, -5, -5, 200, 200, 7);
  return log;
}

function shellSpriteScenario(): string[] {
  const log = stubCanvasGlobals();
  for (const count of [0, 1, 2, 3, 5, 9, 10, 11, 99, 2.9]) {
    const badge = countBadge(count);
    log.push(`badge ${count} ${badgeText(count)} ${badge.ax},${badge.ay}`);
  }
  const names = ['alert', 'hourglass', 'hourglass_flip', 'cobweb', 'storm', 'heart', 'cobweb', 'hourglass'] as IconName[];
  for (const name of names) {
    const icon = fallbackIcon(name);
    log.push(icon ? `icon ${name} ${icon.ax},${icon.ay}` : `icon ${name} none`);
  }
  return log;
}

const FACE: WallSegment = { kind: 'face', x: 16, y: 32, w: 160, style: { base: '#aaa' }, doorways: [{ x: 60, w: 24 } as never] };
const WIDE_FACE: WallSegment = { kind: 'face', x: 0, y: 0, w: 96, style: { base: '#bbb' } };
const SOUTH: WallSegment = { kind: 'south', x: 0, y: 0, w: 50, style: { base: '#bbb' } };
const LAYOUT = {
  id: 'a',
  kind: 'office',
  walls: [FACE, WIDE_FACE, SOUTH],
  furniture: [{ id: 'plant-1', kind: 'plant_tall', tx: 1, ty: 1 }],
} as unknown as AreaLayout;

function seasonalScenario(theme: SeasonalTheme): string[] {
  const log = stubCanvasGlobals();
  const context = recordingContext(log, 'main:', {});
  log.push(
    JSON.stringify([
      seasonal.seasonalGroundTint(theme),
      seasonal.seasonalRugColor(theme, '#123456'),
      seasonal.seasonalWallStyle(theme, { base: '#c0c0c0', trim: '#222' }),
      seasonal.seasonalWallStyle(theme, { base: '#fff', pattern: 'glass' }),
    ]),
  );
  log.push(JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7].map((seed) => seasonal.seasonalCostume(theme, seed))));
  seasonal.decorateSeasonalRug(context, theme, { x: 10.4, y: 20.6, w: 90.5, h: 40.2 });
  seasonal.decorateSeasonalRug(context, theme, { x: 0, y: 0, w: 24, h: 40 });
  for (const segment of [FACE, WIDE_FACE, SOUTH]) seasonal.decorateSeasonalWall(context, theme, segment);
  seasonal.decorateElevator(context, theme, 44.5, 71.2);
  seasonal.drawSeasonalLights(context, theme, LAYOUT, 0.8);
  seasonal.drawSeasonalLights(context, theme, LAYOUT, 0);
  seasonal.drawSeasonalWindow(context, theme, { x: 5, y: 6, w: 40.5, h: 22 }, 12345, 77);
  const view = { x: 0, y: 0, w: 320, h: 200, scale: 1 };
  seasonal.drawSeasonalAmbient(context, theme, view, { x: 80, y: 40, w: 100, h: 90 }, 5000);
  seasonal.drawSeasonalAmbient(context, theme, { ...view, scale: 0.4 }, { x: 80, y: 40, w: 100, h: 90 }, 91234);
  for (const kind of ['plant_tall', 'plant_small', 'desk'] as const) {
    for (const seed of [0, 3, 4]) {
      const sprite = seasonal.seasonalFurniture(theme, kind, LAYOUT, seed);
      log.push(`furniture ${kind} ${seed} ${sprite ? `${sprite.ax},${sprite.ay}` : 'null'}`);
    }
  }
  log.push(`restroom ${String(seasonal.seasonalFurniture(theme, 'plant_small', { ...LAYOUT, kind: 'restroom' }, 0))}`);
  return log;
}

function scenarios(): Record<string, string> {
  const result: Record<string, string> = {
    daylight: hashOf(dayCycleScenario()),
    anim: hashOf(buildAnimationScenario()),
    furnLayer: hashOf(furnitureLayerScenario()),
    particles: sha1(particleScenario().join('\n')),
    shellSprites: sha1(shellSpriteScenario().join('\n')),
  };
  for (const theme of ['none', 'christmas', 'halloween'] as const) result[`seasonal:${theme}`] = sha1(seasonalScenario(theme).join('\n'));
  return result;
}

describe('small world renderers: golden hashes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draw and compute exactly what they did before the refactor', () => {
    const current = scenarios();
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 2)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  });
});
