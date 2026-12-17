// Office desks (front and back views): top, legs, drawer unit and the objects on top.
// Drawing coordinates = footprint (0,0 at the top left; base at y = h*TILE).
import { ramp, type Ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, type BufSprite, floorSheet, rectAt } from '../../core/sprite.util';
import type { Rect } from '../../api.type';
import { MATERIALS } from '../materials.data';
import { pick, rngOf } from '../random.util';
import { contact, frontFace, topFace, underRect, woodGrain } from '../faces.util';
import {
  type DeskItemTone,
  keyboard,
  mouse,
  mug,
  papers,
  pencilCup,
  photoFrame,
  smallSucculent,
  SURFACE_SHADOW,
  SURFACE_SHADOW_LIGHT,
} from '../desk-items.util';
import { monitorBack, monitorFront, staticScreen } from '../screens.util';

/** Screens of a desk: the main one and, on some layouts, a secondary one. */
interface DeskScreens {
  screen: Rect;
  screen2?: Rect;
}

/** Materials of a desk: top, edge, legs and drawer unit. */
interface DeskMats {
  top: Ramp;
  edge: Ramp;
  legs: Ramp;
  ped: Ramp;
}

const DESK_MATERIALS: Readonly<Record<'wood' | 'white' | 'dark', DeskMats>> = {
  wood: { top: MATERIALS.oak, edge: MATERIALS.oakDark, legs: ramp('#e9e8e4', 0.05), ped: ramp('#e6e4de', 0.05) },
  white: { top: MATERIALS.white, edge: ramp('#d7d6d1', 0.05), legs: MATERIALS.steel, ped: ramp('#dcdbd6', 0.05) },
  dark: { top: MATERIALS.walnut, edge: ramp('#5f4535', 0.06), legs: MATERIALS.graphite, ped: ramp('#5a4334', 0.06) },
};

function deskMats(variant: string | undefined): DeskMats {
  return DESK_MATERIALS[variant === 'white' || variant === 'dark' ? variant : 'wood'];
}

/** Mug colours picked by the desk and meeting table layouts. */
export const MUG_COLORS = ['#e2604f', '#3f7fd8', '#f2c14e', '#4cae6a', '#f4f2ee', '#8d66cf'] as const;

/** Contact shadow of the desk and shadow of the gap under the top (composited underneath, after the outline). */
function deskShadow(buf: PixelBuf): void {
  underRect(buf, { x: 3, y: 8, w: 26, h: 7 }, 'rgba(30,34,52,0.2)');
  contact(buf, { x: -1, y: 13, w: 34, h: 4 }, 0.2);
}

/** Tampo + bordas + pernas + gaveteiro (comum a desk e desk_back). */
function deskBody(sheet: BufSprite, mats: DeskMats, seed: number, back: boolean): void {
  const buf = sheet.buf;
  if (back) {
    // Front panel (the viewer's side) covering the gap.
    frontFace(buf, { x: 1, y: 8, w: 30, h: 6 }, mats.ped);
    buf.hline(1, 30, 8, mats.ped.dk);
    buf.hline(2, 29, 11, mats.ped.lt);
  }
  // Legs (sides) with highlights.
  for (const x of [0, 29]) {
    buf.rect(x, 8, 3, 8, mats.legs.base);
    buf.vline(x, 8, 15, mats.legs.lt);
    buf.vline(x + 2, 8, 15, mats.legs.dk);
    buf.hline(x, x + 2, 15, mats.legs.dd);
  }
  if (!back) {
    // Drawer unit under the right side.
    frontFace(buf, { x: 19, y: 8, w: 10, h: 8 }, mats.ped);
    buf.hline(19, 28, 11, mats.ped.dk);
    buf.hline(19, 28, 12, mats.ped.lt);
    buf.hline(22, 25, 9, mats.ped.dd);
    buf.hline(22, 25, 13, mats.ped.dd);
  }
  // Top (12 rows) + edge thickness (2 rows).
  topFace(buf, { x: 0, y: -6, w: 32, h: 12 }, mats.top);
  woodGrain(buf, { x: 1, y: -5, w: 30, h: 10 }, { mat: mats.top, seed: seed });
  buf.hline(0, 31, 6, mats.edge.base);
  buf.hline(0, 31, 7, mats.edge.dk);
  buf.set(0, 6, mats.edge.lt);
}

/** What a desk layout needs to draw the objects on top. */
interface DeskLayoutContext {
  buf: PixelBuf;
  seed: number;
  tone: DeskItemTone;
  mugColor: string;
}

/** Two monitors, keyboard, mouse and a mug. */
function layoutDualMonitor(ctx: DeskLayoutContext): DeskScreens {
  const { buf, seed, tone, mugColor } = ctx;
  const screen = monitorFront(buf, { x: 2, y: -17, w: 16, h: 11 });
  const screen2 = monitorFront(buf, { x: 18, y: -16, w: 13, h: 10 });
  staticScreen(buf, screen2, 'sheet', seed);
  keyboard(buf, { x: 6, y: -1, w: 11 }, tone);
  mouse(buf, 20, 0, tone);
  mug(buf, 26, -2, mugColor);
  return { screen, screen2 };
}

/** One monitor and an open laptop on the right. */
function layoutLaptop(ctx: DeskLayoutContext): DeskScreens {
  const { buf, seed, tone } = ctx;
  const screen = monitorFront(buf, { x: 5, y: -17, w: 16, h: 11 });
  // Open laptop on the right (screen on, with fixed content).
  buf.rect(22, -9, 9, 6, '#3a404d');
  buf.hline(22, 30, -9, '#4d5464');
  const screen2 = { x: 23, y: -8, w: 7, h: 4 };
  staticScreen(buf, screen2, 'ide', seed);
  buf.rect(21, -3, 11, 2, '#c9ced6');
  buf.hline(21, 31, -2, '#9aa1ad');
  buf.hline(22, 31, -1, tone === 'onLight' ? SURFACE_SHADOW_LIGHT : SURFACE_SHADOW);
  keyboard(buf, { x: 8, y: -1, w: 10 }, tone);
  smallSucculent(buf, 1, -3);
  return { screen, screen2 };
}

/** One monitor with sticky notes, a photo frame, papers and a mug. */
function layoutStickyNotes(ctx: DeskLayoutContext): DeskScreens {
  const { buf, tone, mugColor } = ctx;
  const screen = monitorFront(buf, { x: 8, y: -17, w: 16, h: 11 });
  buf.rect(22, -15, 2, 2, '#f7d154');
  buf.rect(9, -15, 2, 2, '#ff9fb2');
  keyboard(buf, { x: 11, y: -1, w: 10 }, tone);
  mouse(buf, 23, 0, tone);
  photoFrame(buf, 2, -5);
  papers(buf, { x: 24, y: -4, w: 6, h: 4 }, tone);
  mug(buf, 3, 0, mugColor);
  return { screen };
}

/** Two monitors (the second one a chart dashboard) and papers. */
function layoutChartMonitor(ctx: DeskLayoutContext): DeskScreens {
  const { buf, seed, tone } = ctx;
  const screen = monitorFront(buf, { x: 4, y: -17, w: 15, h: 11 });
  const screen2 = monitorFront(buf, { x: 19, y: -17, w: 12, h: 10 });
  staticScreen(buf, screen2, 'chart', seed);
  keyboard(buf, { x: 7, y: -1, w: 11 }, tone);
  mouse(buf, 21, 0, tone);
  papers(buf, { x: 1, y: -2, w: 5, h: 4 }, tone);
  return { screen, screen2 };
}

/** One monitor, a headset lying on the desk, a mug and a pencil cup. */
function layoutHeadset(ctx: DeskLayoutContext): DeskScreens {
  const { buf, tone, mugColor } = ctx;
  const screen = monitorFront(buf, { x: 8, y: -17, w: 16, h: 11 });
  keyboard(buf, { x: 11, y: -1, w: 10 }, tone);
  mouse(buf, 23, 0, tone);
  // Headset lying on the desk.
  buf.hline(2, 6, -4, '#3a3f4b');
  buf.set(1, -3, '#3a3f4b');
  buf.set(7, -3, '#3a3f4b');
  buf.rect(1, -2, 2, 2, '#e2604f');
  buf.rect(6, -2, 2, 2, '#e2604f');
  mug(buf, 26, -3, mugColor);
  pencilCup(buf, 28, 2);
  return { screen };
}

/** Default layout: one monitor, a mug, papers and a succulent. */
function layoutSingleMonitor(ctx: DeskLayoutContext): DeskScreens {
  const { buf, tone, mugColor } = ctx;
  const screen = monitorFront(buf, { x: 8, y: -17, w: 16, h: 11 });
  keyboard(buf, { x: 11, y: -1, w: 10 }, tone);
  mouse(buf, 23, 0, tone);
  mug(buf, 3, -2, mugColor);
  papers(buf, { x: 25, y: -4, w: 6, h: 4 }, tone);
  smallSucculent(buf, 26, 2);
  return { screen };
}

/** Layouts of the objects on a desk, indexed by seed (0 = default). */
const DESK_LAYOUTS: readonly ((ctx: DeskLayoutContext) => DeskScreens)[] = [
  layoutSingleMonitor,
  layoutDualMonitor,
  layoutLaptop,
  layoutStickyNotes,
  layoutChartMonitor,
  layoutHeadset,
];

/** Objects on the desk (variations by seed). Returns the main screen rectangle and the secondary one. */
function deskTop(sheet: BufSprite, seed: number, tone: DeskItemTone): DeskScreens {
  const rnd = rngOf(seed, 11);
  const layout = DESK_LAYOUTS[seed % DESK_LAYOUTS.length] ?? layoutSingleMonitor;
  return layout({ buf: sheet.buf, seed, tone, mugColor: pick(rnd, MUG_COLORS) });
}

/** Tone of the objects according to the top: on white, one step darker and with a firm shadow. */
function itemTone(variant: string | undefined): DeskItemTone {
  return variant === 'white' ? 'onLight' : 'light';
}

/** Office desk seen from the front, with monitors and small objects on top (layout chosen by the seed). */
export function desk(variant: string | undefined, seed: number): BufFurniture {
  const sheet = floorSheet(2, 1, 20);
  const mats = deskMats(variant);
  deskBody(sheet, mats, seed, false);
  const scr = deskTop(sheet, seed, itemTone(variant));
  sheet.buf.outline();
  deskShadow(sheet.buf);
  sheet.rects = { screen: rectAt(sheet, scr.screen.x, scr.screen.y, scr.screen.w, scr.screen.h) };
  if (scr.screen2) sheet.rects.screen2 = rectAt(sheet, scr.screen2.x, scr.screen2.y, scr.screen2.w, scr.screen2.h);
  return { base: sheet };
}

/** Office desk seen from behind: front panel and the backs of the monitors. */
export function deskBack(variant: string | undefined, seed: number): BufFurniture {
  const sheet = floorSheet(2, 1, 12);
  const mats = deskMats(variant);
  const buf = sheet.buf;
  deskBody(sheet, mats, seed, true);
  const rnd = rngOf(seed, 12);
  const layoutIndex = seed % 4;
  const mugC = pick(rnd, MUG_COLORS);
  const tone = itemTone(variant);
  // Back in light plastic; on the dark (walnut) desk, medium grey so it does not glow too much.
  const plastic = variant === 'dark' ? 'mid' : 'light';
  if (layoutIndex === 1) {
    monitorBack(buf, { x: 2, y: -7, w: 15, h: 10 }, plastic);
    monitorBack(buf, { x: 17, y: -6, w: 13, h: 9 }, plastic);
  } else {
    monitorBack(buf, { x: 8, y: -7, w: 16, h: 10 }, plastic);
    if (layoutIndex === 2) smallSucculent(buf, 26, 0);
    else papers(buf, { x: 25, y: -1, w: 6, h: 4 }, tone);
    if (layoutIndex === 3) photoFrame(buf, 2, -3);
    else mug(buf, 2, 0, mugC);
  }
  buf.outline();
  deskShadow(buf);
  return { base: sheet };
}
