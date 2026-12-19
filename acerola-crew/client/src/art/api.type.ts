// CONTRACT of the art module (procedural pixel art).
//
// - Implementation: client/src/art/art.module.ts (+ internal files under art/).
// - Consumers: client/src/world/** (office render) and client/src/ui/** (avatars).
// - Rule: changes here must be ADDITIVE. Do not rename/remove types, kinds or functions.
//
// General conventions
// - World in "world pixels"; 1 tile = TILE px. Everything is 1x pixel art, scaled up by the camera
//   with imageSmoothingEnabled = false.
// - Perspective: top-down 3/4, like modern office pixel art tilesets. See ART DIRECTION below. We see the top and the FRONT (south face)
//   of objects. North walls show the face (2 tiles high); side and south walls appear
//   only as a thin "cap" so they do not hide the inside of the rooms.
// - Light comes from above/left: lighter tops, darker front faces, soft shadow underneath.
// - Sprites are cached HTMLCanvasElement (generate once, always reuse).

// ART DIRECTION (top-down 3/4 pixel art of a modern office, bright and detailed)
// - Bright, clean office: light porcelain tiles with subtle grout, warm wood in the lounge, light walls,
//   bluish glass partitions, shelves with colorful binders, potted plants, paintings, a sign with the name.
// - Desk islands with 1-2 bright bluish-screen monitors, keyboard, mouse, mug, papers; graphite chairs.
// - Kitchenette with a light counter and marble backsplash, steel sink, coffee machine, fridge; water cooler with a blue jug.
// - Lounge with a blue/blue-gray sofa and orange cushions, rug, center table, bonsai, large printer.
// - Light palette (cool neutrals + warm wood + saturated accents on objects); 1px dark blue-gray outline
//   (not black); 3-4 tones per material; specular highlights; contact shadows; many small details.

import type { AppearanceParts } from '../../../shared/appearance/appearance.module';
import type { FurnitureKind } from './furniture.data';
import type { HeldItem, Pose } from './pose.type';

export { FURNITURE } from './furniture.data';
export type { FurnitureDef, FurnitureKind } from './furniture.data';

/** Size of one world tile, in world pixels. */
export const TILE = 16;

/** Direction a character faces or walks toward. */
export type Dir = 'down' | 'up' | 'left' | 'right';

export type { HeldItem, Pose } from './pose.type';

/** Hair styles a character can have. */
export type HairStyle =
  | 'short'
  | 'buzz'
  | 'spiky'
  | 'side_part'
  | 'curly'
  | 'afro'
  | 'bob'
  | 'long'
  | 'ponytail'
  | 'bun'
  | 'pigtails'
  | 'mohawk'
  | 'bald'
  | 'wavy';

/** Upper-body clothing styles a character can wear. */
export type TopStyle = 'tshirt' | 'hoodie' | 'shirt_tie' | 'sweater' | 'jacket' | 'blouse' | 'polo';

/** Head accessories a character can wear. */
export type Accessory = 'none' | 'glasses' | 'sunglasses' | 'headphones' | 'cap' | 'beanie' | 'earrings' | 'bow';

/** Everything that decides how a character looks: colors, styles and optional extras. */
export interface Appearance {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  eyes: string;
  top: string;
  topAccent: string;
  topStyle: TopStyle;
  bottom: string;
  shoes: string;
  accessory: Accessory;
  accessoryColor: string;
  /** Badge/lanyard around the neck (used to tell subagents apart). null = no badge. */
  lanyard: string | null;
  look: 'f' | 'm';
  /** (Optional, additive) Beard/mustache, only drawn for look 'm'. Absent = no facial hair. */
  facialHair?: 'none' | 'stubble' | 'beard' | 'mustache' | 'goatee';
  /** (Optional, additive) Lower-body clothing. Absent = pants. */
  bottomStyle?: 'pants' | 'shorts' | 'skirt';
}

/** Axis-aligned rectangle, in pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Dynamic regions inside a sprite (in sprite px, relative to the top-left corner). */
export type SpriteRectName =
  | 'screen'
  | 'board'
  | 'glass'
  | 'face'
  | 'tv'
  | 'sign'
  | 'art'
  | 'glow'
  /**
   * (Additive) 2nd monitor/laptop of the `desk`, when there is one. The sprite already carries a fixed
   * dimmed content (spreadsheet/editor/dashboard); the world MAY draw on top (e.g. drawScreen 'off'
   * when the room goes dark, or another mode when the owner is working). Ignoring it also works.
   */
  | 'screen2';

/** A cached canvas image with its anchor point and optional dynamic regions. */
export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Anchor point inside the sprite (px). See the conventions in FurnitureDef / characterSprite. */
  ax: number;
  ay: number;
  rects?: Partial<Record<SpriteRectName, Rect>>;
}

/** Sprites of a furniture piece. `front` is drawn ON TOP of whoever sits/stands inside (e.g. chair backrest, stall door). */
export interface FurnitureSprites {
  base: Sprite;
  front?: Sprite;
}

/** Everything needed to pick one character frame: who, which way, which pose and frame. */
export interface CharacterFrameRequest {
  appearance: Appearance;
  dir: Dir;
  pose: Pose;
  frame: number;
  held?: HeldItem;
  /** For poses that can be standing or seated (raise_hand, read, talk). */
  seated?: boolean;
  /** Seasonal accessory; absent keeps the original appearance. */
  costume?: 'santa' | 'witch' | 'pumpkin' | 'vampire';
}

/** Kinds of floor the world can draw. */
export type FloorKind =
  | 'carpet' // project rooms (uses the room theme's tint/tint2)
  | 'wood' // lounge
  | 'tile_check' // kitchenette (checkerboard)
  | 'tile_white' // restroom
  | 'concrete' // hallway (burnished/polished concrete)
  | 'marble' // reception
  | 'grass' // outdoor area
  | 'sidewalk' // outdoor sidewalk
  | 'street'; // outdoor street (lane markings drawn by the render if wanted)

/** Surface patterns a wall face can use. */
export type WallPattern = 'plain' | 'stripes' | 'tiles' | 'wood_panel' | 'brick' | 'glass' | 'marble';

/** Look of a wall: base color, optional trim and pattern. */
export interface WallStyle {
  /** Base color of the wall face. */
  base: string;
  /** Detail color (baseboard/stripe). */
  trim?: string;
  pattern?: WallPattern;
  /** Exterior wall of the building (more sober tone, may have a brick/concrete texture). */
  exterior?: boolean;
}

/** An opening in a wall where the face is not drawn. */
export interface Doorway {
  /** Start of the opening in world px (absolute) and its width in px. */
  x: number;
  w: number;
}

/** Content a screen (monitor/TV) can display. */
export type ScreenMode =
  | 'off' // monitor turned off (matte navy blue with a diagonal reflection; never almost black)
  | 'standby' // (additive) on but unused: blue background with a slowly pulsing logo, e.g. a vacant desk with the room lit
  | 'idle' // soft screensaver
  | 'code' // editor with scrolling colorful lines of code
  | 'terminal' // dark terminal with green text appearing
  | 'browser' // web page (address bar + blocks)
  | 'search' // search results / magnifying glass
  | 'chat' // conversation (alternating bubbles)
  | 'docs' // text document
  | 'tasks' // checkbox list
  | 'alert' // screen blinking amber (needs attention)
  | 'progress' // dark terminal with a progress bar/spinner moving (waiting for a command to finish)
  // --- social life (additive; meant for the lounge TV and the arcade, but valid for any screen)
  | 'show' // animated TV show; FIXED mapping by `seed`: seed % 3 === 0 soccer (field, players, ball; from time to time the ball enters the goal and the screen flashes "GOL"), 1 soap opera (two close-up faces, hearts), 2 cartoon (vivid colors)
  | 'game'; // video game (two players); FIXED mapping by `seed`: seed % 2 === 0 split-screen racing (two little cars on the track), 1 fighting (two fighters and health bars)

/** Colors and variants that give a project room its own identity. */
export interface RoomTheme {
  carpet: string;
  carpet2: string;
  wall: WallStyle;
  accent: string;
  deskVariant: string;
  chairVariant: string;
}

/** Small pixel art icons (~8-12px) for states shown above the head. */
export type IconName =
  | 'alert'
  | 'question'
  | 'zzz'
  | 'check'
  | 'heart'
  | 'coffee'
  | 'music'
  | 'idea'
  | 'sweat'
  | 'star'
  | 'lightning'
  | 'chat'
  | 'box'
  | 'wave'
  | 'hourglass' // hourglass (waiting for a shell)
  | 'hourglass_flip' // the same hourglass turning over (alternate with 'hourglass' to animate)
  | 'cobweb' // cobweb (~12px) for the corner of the chair/character when the wait gets long
  | 'storm' // little rain cloud with lightning (something failed)
  // --- social life (additive)
  | 'coin' // golden coin with a shine (~8px), earned money
  | 'sparkle' // 4-point sparkle (~9px), got dressed up at the mirror
  | 'trophy' // golden trophy (~10px), won the match/bet
  | 'hand_rock' // rock gesture (fist) (~10px), rock-paper-scissors reveal
  | 'hand_paper' // paper gesture (open hand) (~10px)
  | 'hand_scissors'; // scissors gesture (V) (~10px)

/** Signature that art/art.module.ts must export (the world and the UI depend on it). */
export interface ArtModule {
  appearanceFromSeed(seed: number, opts?: { look?: 'f' | 'm'; sub?: boolean; parts?: AppearanceParts }): Appearance;
  /** Anchor: (ax, ay) = center of the feet (point on the ground). The character takes ~14-18px of width and ~24-28px of height. */
  characterSprite(req: CharacterFrameRequest): Sprite;
  poseFrameCount(pose: Pose): number;
  /** Duration of each frame of the pose, in ms. */
  poseFrameDuration(pose: Pose): number;
  /**
   * `opts.seed` (optional, additive) varies the details of repeated items (objects on the desk, books on the
   * shelf, binders...). Without a seed, variation 0 is used. Sprites stay cached by (kind, variant, state, seed % N).
   */
  furnitureSprites(kind: FurnitureKind, variant?: string, state?: number, opts?: { seed?: number }): FurnitureSprites;
  /** Draws a floor area (world px, multiples of TILE). `seed` varies the details per tile. */
  drawFloor(
    ctx: CanvasRenderingContext2D,
    kind: FloorKind,
    x: number,
    y: number,
    w: number,
    h: number,
    opts: { seed: number; tint?: string; tint2?: string },
  ): void;
  /** Decorative rug over the floor. */
  drawRug(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, seed: number): void;
  /** North wall face: height 2*TILE from y, with a dark "cap" on top and a baseboard at the bottom. */
  drawWallFace(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, style: WallStyle, opts?: { doorways?: Doorway[] }): void;
  /** Wall cap (sides and stretches without a face), arbitrary rectangle. */
  drawWallTop(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, style: WallStyle): void;
  /** South wall: 1 tile high (cap + short low wall), with optional openings. */
  drawSouthWall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, style: WallStyle, opts?: { doorways?: Doorway[] }): void;
  /** Animated screen content (monitor/TV). `r` in world px. `t` in ms. */
  drawScreen(ctx: CanvasRenderingContext2D, r: Rect, mode: ScreenMode, t: number, seed: number): void;
  /** Post-its of the kanban board (columns: to do / doing / done). */
  drawBoard(ctx: CanvasRenderingContext2D, r: Rect, items: readonly { status: 'pending' | 'in_progress' | 'completed' }[], t: number): void;
  /** Sky + horizon seen through the window according to the local hour (0-24, fractional). */
  drawWindowView(ctx: CanvasRenderingContext2D, r: Rect, hour: number, t: number, seed: number): void;
  drawClock(ctx: CanvasRenderingContext2D, r: Rect, date: Date): void;
  roomTheme(seed: number): RoomTheme;
  iconSprite(name: IconName): Sprite;
  /**
   * (Optional, additive) Soccer play of drawScreen('show') with seed % 3 === 0, at instant `t`:
   * from `progress >= goalAt` on the screen flashes "GOL" (ball in the right goal if `right`). The world
   * uses it so the crowd celebrates along with the TV.
   */
  footballLance?(t: number, seed: number): { lance: number; progress: number; right: boolean; period: number; goalAt: number };
  /** Avatar (head + shoulders) scaled up for the UI. `parts`: pieces of the edited character (see AgentInfo.parts). */
  avatarCanvas(seed: number, opts?: { look?: 'f' | 'm'; sub?: boolean; scale?: number; parts?: AppearanceParts }): HTMLCanvasElement;
}
