// Every option of the look must change the picture: a registry entry that was lost (or a painter that stopped painting) would
// leave an option that looks like "none". The golden test catches any change; this one says which option broke and why.
import { describe, expect, it } from 'vitest';
import { ACCESSORIES, FACIAL_HAIR, TOP_STYLES } from '../../../../../../shared/appearance/appearance.module';
import type { Appearance, CharacterFrameRequest, Dir, HeldItem } from '../../../api.type';
import { appearanceFromSeed } from '../../appearance.util';
import { renderCharacter } from '../../render.module';

const BASE: Appearance = { ...appearanceFromSeed(4242), hairStyle: 'short', facialHair: 'none', accessory: 'none', lanyard: null };

/** The sprite's pixels as one string, to compare two renderings. */
function picture(request: Partial<Omit<CharacterFrameRequest, 'appearance'>> & { appearance?: Partial<Appearance> }): string {
  const { appearance, ...rest } = request;
  const sprite = renderCharacter({ appearance: { ...BASE, ...appearance }, pose: 'stand', dir: 'down', frame: 0, ...rest });
  return Array.from(sprite.buf.data).join(',');
}

describe('accessories', () => {
  it('each one changes the picture from the sides where it is seen', () => {
    for (const accessory of ACCESSORIES.filter((name) => name !== 'none')) {
      for (const dir of ['down', 'left'] as const satisfies readonly Dir[]) {
        expect(picture({ dir, appearance: { accessory } }), `${accessory} ${dir}`).not.toBe(picture({ dir }));
      }
    }
  });

  it('earrings are not seen from behind, the other accessories are', () => {
    for (const accessory of ACCESSORIES.filter((name) => name !== 'none')) {
      const changes = picture({ dir: 'up', appearance: { accessory } }) !== picture({ dir: 'up' });
      expect(changes, accessory).toBe(accessory !== 'earrings');
    }
  });
});

describe('facial hair', () => {
  it('each style changes the picture from the front and in profile, and none from behind', () => {
    for (const facialHair of FACIAL_HAIR.filter((name) => name !== 'none')) {
      expect(picture({ appearance: { facialHair } }), `${facialHair} down`).not.toBe(picture({}));
      expect(picture({ dir: 'left', appearance: { facialHair } }), `${facialHair} left`).not.toBe(picture({ dir: 'left' }));
      expect(picture({ dir: 'up', appearance: { facialHair } }), `${facialHair} up`).toBe(picture({ dir: 'up' }));
    }
  });
});

describe('tops', () => {
  it('draw a different shirt each, from the front, behind and in profile', () => {
    for (const dir of ['down', 'up', 'left'] as const) {
      const pictures = TOP_STYLES.map((topStyle) => picture({ dir, appearance: { topStyle } }));
      expect(new Set(pictures).size, dir).toBe(TOP_STYLES.length);
    }
  });
});

describe('costumes', () => {
  it('each one changes the picture', () => {
    for (const costume of ['santa', 'witch', 'pumpkin', 'vampire'] as const) {
      expect(picture({ costume }), costume).not.toBe(picture({}));
    }
  });
});

describe('held items', () => {
  const ITEMS: readonly HeldItem[] = [
    'coffee',
    'water',
    'papers',
    'laptop',
    'book',
    'box',
    'paddle',
    'popcorn',
    'controller',
    'phone',
    'comb',
  ];

  it('each one changes the picture', () => {
    for (const held of ITEMS) expect(picture({ held }), held).not.toBe(picture({}));
  });

  it('the lipstick shows from the front', () => {
    expect(picture({ held: 'lipstick' })).not.toBe(picture({ held: 'none' }));
  });

  it('the three hand gestures differ from each other', () => {
    const gestures = (['rock', 'paper', 'scissors'] as const).map((held) => picture({ pose: 'rps', held }));
    expect(new Set(gestures).size).toBe(3);
  });
});

describe('lanyard', () => {
  it('shows from the front, behind and in profile', () => {
    for (const dir of ['down', 'up', 'left'] as const) {
      expect(picture({ dir, appearance: { lanyard: '#3366cc' } }), dir).not.toBe(picture({ dir }));
    }
  });
});

describe('facing right', () => {
  it('is the mirror image of facing left', () => {
    const left = renderCharacter({ appearance: BASE, pose: 'walk', dir: 'left', frame: 1 });
    const right = renderCharacter({ appearance: BASE, pose: 'walk', dir: 'right', frame: 1 });
    expect(right.ax).toBe(left.buf.w - left.ax);
    for (let y = 0; y < left.buf.h; y++) {
      for (let x = 0; x < left.buf.w; x++) {
        const l = (y * left.buf.w + x) * 4;
        const r = (y * left.buf.w + (left.buf.w - 1 - x)) * 4;
        expect(right.buf.data[r + 3], `alpha at ${x},${y}`).toBe(left.buf.data[l + 3]);
      }
    }
  });
});
