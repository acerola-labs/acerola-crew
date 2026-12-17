// The sprite requests the regression test (render.golden.test.ts) renders and fingerprints. They are chosen to touch every
// branch of the character renderer: each pose, frame, direction and held item; every hair, top, bottom, accessory and
// facial-hair style; each seasonal costume; the lanyard; and a spread of randomly drawn looks. The order of this list is part of
// the golden file: changing it invalidates the file (the test says so), so add new cases at the end of a group's loop.
import { ACCESSORIES, BOTTOM_STYLES, FACIAL_HAIR, HAIR_STYLES, TOP_STYLES } from '../../../../shared/appearance/appearance.module';
import type { Appearance, CharacterFrameRequest, Dir, HeldItem, Pose } from '../api.type';
import { appearanceFromSeed } from './appearance.util';
import { POSE_FRAMES } from './render.module';

/** One sprite request of the golden regression test, with a readable name. */
export interface GoldenCase {
  /** Human-readable name of the case, shown when its sprite changes. */
  label: string;
  request: CharacterFrameRequest;
}

const DIRECTIONS: readonly Dir[] = ['down', 'up', 'left', 'right'];
const POSES = Object.keys(POSE_FRAMES) as Pose[];
const HELD_ITEMS: readonly HeldItem[] = [
  'none',
  'coffee',
  'water',
  'papers',
  'laptop',
  'book',
  'box',
  'paddle',
  'popcorn',
  'controller',
  'rock',
  'paper',
  'scissors',
  'phone',
  'lipstick',
  'comb',
];
const COSTUMES = ['santa', 'witch', 'pumpkin', 'vampire'] as const;

/** Poses used when only the look of the character is being varied. */
const SAMPLE_POSES: readonly Pose[] = ['stand', 'walk', 'sit', 'type', 'wait', 'sleep', 'drink', 'raise_hand'];

/** Poses worn with each seasonal costume. */
const COSTUME_POSES: readonly Pose[] = ['stand', 'walk', 'sit', 'type', 'sleep', 'wait'];

/** Poses rendered for each randomly drawn look. */
const LOOK_POSES: readonly Pose[] = ['stand', 'walk', 'type', 'sit', 'rps', 'groom'];

/** A named character used by the pose group. */
interface NamedLook {
  name: string;
  look: Appearance;
}

/** One animation step: which pose, which frame of it and which direction. */
interface PoseStep {
  pose: Pose;
  frame: number;
  dir: Dir;
}

function framesOf(pose: Pose): number[] {
  return Array.from({ length: POSE_FRAMES[pose] }, (_, i) => i);
}

/** Every pose x frame x direction (the unit the other groups repeat). */
function* poseFrames(poses: readonly Pose[]): Generator<PoseStep> {
  for (const pose of poses) for (const frame of framesOf(pose)) for (const dir of DIRECTIONS) yield { pose, frame, dir };
}

/** Every held item, standing and seated, for one character at one animation step. */
function* heldCases(character: NamedLook, step: PoseStep): Generator<GoldenCase> {
  const { name, look } = character;
  const { pose, frame, dir } = step;
  for (const seated of [undefined, true]) {
    for (const held of HELD_ITEMS) {
      yield {
        label: `pose ${name} ${pose}#${frame} ${dir}${seated ? ' seated' : ''} held=${held}`,
        request: { appearance: look, pose, frame, dir, seated, held },
      };
    }
  }
}

/** Group 1: all poses, frames, directions, seated or not, with every held item, on two different characters. */
function* poseCases(): Generator<GoldenCase> {
  const characters: NamedLook[] = [
    { name: 'f11', look: appearanceFromSeed(11, { look: 'f' }) },
    { name: 'm12', look: appearanceFromSeed(12, { look: 'm' }) },
  ];
  for (const character of characters) {
    for (const step of poseFrames(POSES)) yield* heldCases(character, step);
  }
  // A frame number outside the animation wraps around (negative and too big).
  for (const frame of [-1, 5, 99]) {
    for (const dir of DIRECTIONS)
      yield { label: `wrap stand#${frame} ${dir}`, request: { appearance: characters[0].look, pose: 'walk', frame, dir } };
  }
}

/** The looks of group 2: the base character with one part changed at a time. */
function partVariants(base: Appearance): Array<[string, Appearance]> {
  return [
    ...HAIR_STYLES.map((style): [string, Appearance] => [`hair=${style}`, { ...base, hairStyle: style }]),
    ...TOP_STYLES.map((style): [string, Appearance] => [`top=${style}`, { ...base, topStyle: style }]),
    ...BOTTOM_STYLES.map((style): [string, Appearance] => [`bottom=${style}`, { ...base, bottomStyle: style }]),
    ...ACCESSORIES.map((style): [string, Appearance] => [`accessory=${style}`, { ...base, accessory: style }]),
    ...FACIAL_HAIR.map((style): [string, Appearance] => [`facial=${style}`, { ...base, facialHair: style }]),
    ['lanyard', { ...base, lanyard: '#3fa7ff' }],
    ['dark skin', { ...base, skin: '#4a2c1c' }],
    ['light skin', { ...base, skin: '#f6d9c4' }],
  ];
}

/** Group 2: every hair, top, bottom, accessory and facial-hair style, one at a time over a base character. */
function* partCases(): Generator<GoldenCase> {
  for (const [name, look] of partVariants(appearanceFromSeed(7, { look: 'm' }))) {
    for (const { pose, frame, dir } of poseFrames(SAMPLE_POSES)) {
      yield { label: `part ${name} ${pose}#${frame} ${dir}`, request: { appearance: look, pose, frame, dir } };
    }
  }
}

/** Group 3: each seasonal costume on top of the usual poses. */
function* costumeCases(): Generator<GoldenCase> {
  const look = appearanceFromSeed(21, { look: 'f' });
  for (const costume of COSTUMES) {
    for (const { pose, frame, dir } of poseFrames(COSTUME_POSES)) {
      yield { label: `costume ${costume} ${pose}#${frame} ${dir}`, request: { appearance: look, pose, frame, dir, costume } };
    }
  }
}

/** Group 4: forty randomly drawn looks (and some sub-agent looks) in the most common poses. */
function* lookCases(): Generator<GoldenCase> {
  for (let seed = 1; seed <= 40; seed++) {
    const look = appearanceFromSeed(seed);
    for (const pose of LOOK_POSES) {
      for (const dir of DIRECTIONS) yield { label: `look seed=${seed} ${pose} ${dir}`, request: { appearance: look, pose, frame: 0, dir } };
    }
  }
  for (let seed = 1; seed <= 10; seed++) {
    const look = appearanceFromSeed(seed, { sub: true });
    for (const dir of DIRECTIONS)
      yield { label: `sub seed=${seed} stand ${dir}`, request: { appearance: look, pose: 'stand', frame: 0, dir } };
  }
}

/** Every case, in a fixed order. */
export function* goldenCases(): Generator<GoldenCase> {
  yield* poseCases();
  yield* partCases();
  yield* costumeCases();
  yield* lookCases();
}
