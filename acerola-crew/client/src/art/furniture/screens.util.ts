// Monitors and screen contents (pure): front view, back view and static secondary screens.
import type { Rect } from '../api.type';
import type { PixelBuf } from '../core/pixbuf/pixbuf.module';
import { SURFACE_SHADOW, SURFACE_SHADOW_LIGHT } from './desk-items.util';
import { SCREEN_BG } from './materials.data';
import { pick, rngOf, type Rng } from './random.util';

const STATIC_SCREEN_SALT = 41;

/** Monitor seen from the front: frame, screen (the returned rectangle), neck and base. */
export function monitorFront(buf: PixelBuf, area: Rect): Rect {
  const { x, y, w, h } = area;
  // Monitor shadow on the desk top (light from the top left).
  buf.hline(x + 3, x + w - 2, y + h + 3, SURFACE_SHADOW);
  buf.rect(x, y, w, h, '#2c313d');
  buf.hline(x, x + w - 1, y, '#3e4554');
  buf.vline(x, y, y + h - 1, '#363c4a');
  buf.hline(x, x + w - 1, y + h - 1, '#232732');
  const screen = { x: x + 1, y: y + 1, w: w - 2, h: h - 2 };
  // Default background = screen off (the world draws the animated content on top).
  buf.rect(screen.x, screen.y, screen.w, screen.h, SCREEN_BG);
  buf.rect(screen.x, screen.y, screen.w, 1, '#2a3d5f');
  for (let i = 0; i < screen.h; i++) buf.set(screen.x + screen.w - 3 - i, screen.y + i, '#2f4569');
  buf.set(x + w - 2, y + h - 1, '#5fd07a');
  // Neck and base.
  const cx = x + Math.floor(w / 2) - 1;
  buf.rect(cx, y + h, 2, 2, '#4a5060');
  buf.rect(cx - 2, y + h + 2, 6, 1, '#5b6272');
  buf.set(cx - 2, y + h + 2, '#6b7282');
  return screen;
}

/** Fixed content of a secondary screen (2nd monitor / laptop). */
export type StaticScreen = 'sheet' | 'ide' | 'chart';

const SPREADSHEET_HIGHLIGHTS = ['#6fa784', '#d29b58', '#7d9ad0'];
const CHART_BAR_COLORS = ['#4a86c8', '#4fae7a', '#d09a4a'];
const CODE_COLORS = ['#a0628e', '#4f8fa6', '#a8a35f', '#4f9c68', '#8a72b0', '#b08156'];

/** Spreadsheet: blue header, label column, grid and a few highlighted cells. */
function drawSheet(buf: PixelBuf, screen: Rect, rnd: Rng): void {
  const { x, y, w, h } = screen;
  buf.rect(x, y, w, h, '#b4c0d2');
  buf.hline(x, x + w - 1, y, '#5f86c4');
  buf.vline(x, y + 1, y + h - 1, '#9aa8bd');
  for (let row = y + 2; row < y + h; row += 2) buf.hline(x + 1, x + w - 1, row, '#a2afc3');
  for (let col = x + 4; col < x + w; col += 4) buf.vline(col, y + 1, y + h - 1, '#a2afc3');
  for (let i = 0; i < 3; i++) {
    const cellX = x + 1 + 4 * Math.floor(rnd() * Math.max(1, Math.floor((w - 1) / 4)));
    const cellY = y + 1 + 2 * Math.floor(rnd() * Math.max(1, Math.floor((h - 1) / 2)));
    buf.rect(cellX, cellY, Math.min(3, x + w - cellX), 1, pick(rnd, SPREADSHEET_HIGHLIGHTS));
  }
}

/** Dashboard: title, rising bars and a base line. */
function drawChart(buf: PixelBuf, screen: Rect, rnd: Rng): void {
  const { x, y, w, h } = screen;
  buf.rect(x, y, w, h, '#22304a');
  buf.hline(x + 1, x + Math.max(1, Math.floor(w / 2)), y + 1, '#6d7f9e');
  const base = y + h - 1;
  buf.hline(x, x + w - 1, base, '#3d4f70');
  for (let col = x + 1, bar = 0; col < x + w - 1; col += 2, bar++) {
    const barHeight = Math.max(1, Math.min(h - 3, 1 + Math.floor(rnd() * (h - 3)) + Math.floor(bar / 2)));
    buf.vline(col, base - barHeight, base - 1, CHART_BAR_COLORS[bar % CHART_BAR_COLORS.length]);
  }
}

/** Dark code editor with lines of desaturated syntax colours. */
function drawIde(buf: PixelBuf, screen: Rect, rnd: Rng): void {
  const { x, y, w, h } = screen;
  buf.rect(x, y, w, h, '#232a3d');
  buf.vline(x, y, y + h - 1, '#2c3449');
  for (let row = y + 1; row < y + h; row += 2) {
    let col = x + 2 + Math.floor(rnd() * 3);
    const tokens = 1 + Math.floor(rnd() * 3);
    for (let token = 0; token < tokens && col < x + w - 1; token++) {
      const tokenWidth = Math.min(1 + Math.floor(rnd() * 4), x + w - 1 - col);
      buf.hline(col, col + tokenWidth - 1, row, pick(rnd, CODE_COLORS));
      col += tokenWidth + 1;
    }
  }
}

const STATIC_SCREEN_DRAWERS: Readonly<Record<StaticScreen, (buf: PixelBuf, screen: Rect, rnd: Rng) => void>> = {
  sheet: drawSheet,
  chart: drawChart,
  ide: drawIde,
};

/**
 * "Powered on" secondary screen with fixed content, slightly dimmed (about 60-75% of the main screen's
 * brightness): spreadsheet, editor or chart dashboard. Breaks up the dark block of desk islands without
 * competing with the animated main screen.
 */
export function staticScreen(buf: PixelBuf, screen: Rect, kind: StaticScreen, seed: number): void {
  STATIC_SCREEN_DRAWERS[kind](buf, screen, rngOf(seed, STATIC_SCREEN_SALT));
}

/** Colours of a monitor back in one plastic tone. */
interface MonitorBackPalette {
  hi: string;
  lt: string;
  base: string;
  dk: string;
  line: string;
  stand: string;
  foot: string;
  logo: string;
}

/** Plastic tone of a monitor back: 'light' by default, 'mid' (medium grey) on dark desks. */
export type MonitorBackTone = 'light' | 'mid';

const MONITOR_BACK_PALETTES: Readonly<Record<MonitorBackTone, MonitorBackPalette>> = {
  mid: {
    hi: '#b4bcc8',
    lt: '#a3abb8',
    base: '#8f98a6',
    dk: '#747d8c',
    line: '#454c5a',
    stand: '#6b7383',
    foot: '#596170',
    logo: '#cfd5de',
  },
  light: {
    hi: '#e6eaf0',
    lt: '#d8dee6',
    base: '#c9d0da',
    dk: '#aab3c0',
    line: '#5b6577',
    stand: '#9aa3b0',
    foot: '#7d8696',
    logo: '#f6f8fb',
  },
};

/** Stand (foot and neck) of a monitor back, drawn before the shell so it shows below it. */
function drawMonitorStand(buf: PixelBuf, area: Rect, pal: MonitorBackPalette): void {
  const { x, y, w, h } = area;
  const cx = x + Math.floor(w / 2);
  buf.hline(x + 2, x + w - 1, y + h + 3, SURFACE_SHADOW_LIGHT);
  buf.rect(cx - 4, y + h + 1, 8, 2, pal.foot);
  buf.hline(cx - 4, cx + 3, y + h + 1, pal.stand);
  buf.set(cx - 4, y + h + 2, pal.line);
  buf.set(cx + 3, y + h + 2, pal.line);
  buf.rect(cx - 1, y + h - 1, 2, 3, pal.stand);
  buf.vline(cx, y + h - 1, y + h + 1, pal.dk);
}

/** Shell of a monitor back: bright top, light left side, shaded right/bottom and its own outline. */
function drawMonitorShell(buf: PixelBuf, area: Rect, pal: MonitorBackPalette): void {
  const { x, y, w, h } = area;
  // The sides sit over the desk top, where the automatic outline does not reach.
  buf.rect(x, y, w, h, pal.base);
  buf.hline(x + 1, x + w - 2, y + 1, pal.lt);
  buf.vline(x + 1, y + 1, y + h - 2, pal.lt);
  buf.vline(x + w - 2, y + 1, y + h - 2, pal.dk);
  buf.hline(x + 1, x + w - 2, y + h - 2, pal.dk);
  buf.hline(x, x + w - 1, y, pal.hi);
  buf.vline(x, y + 1, y + h - 1, pal.line);
  buf.vline(x + w - 1, y + 1, y + h - 1, pal.line);
  buf.hline(x, x + w - 1, y + h - 1, pal.line);
  buf.set(x, y, pal.lt);
  buf.set(x + w - 1, y, pal.dk);
  // Vent strip (alternating slits) near the top.
  for (let col = x + 3; col <= x + w - 4; col += 2) buf.set(col, y + 2, pal.dk);
}

/** VESA mount bump with a discreet logo, and the cable running down the side of the stand. */
function drawMonitorMount(buf: PixelBuf, area: Rect, pal: MonitorBackPalette): void {
  const { x, y, w, h } = area;
  const cx = x + Math.floor(w / 2);
  const mountHeight = Math.max(2, h - 6);
  buf.rect(cx - 3, y + 4, 6, mountHeight, pal.lt);
  buf.hline(cx - 3, cx + 2, y + 4, pal.hi);
  buf.hline(cx - 3, cx + 2, y + 4 + mountHeight - 1, pal.dk);
  buf.vline(cx + 2, y + 5, y + 4 + mountHeight - 1, pal.dk);
  buf.set(cx - 1, y + 5, pal.logo);
  buf.set(cx, y + 5, pal.logo);
  buf.vline(cx + 2, y + h, y + h + 2, pal.line);
}

/**
 * Back of a monitor (for desk_back): plastic shell (light by default, medium grey on dark desks) with
 * 3 tones and its own outline, vent strip, VESA mount bump with logo, visible foot and cable. Never dark
 * like a screen: the back has to read as a back.
 */
export function monitorBack(buf: PixelBuf, area: Rect, tone: MonitorBackTone = 'light'): void {
  const pal = MONITOR_BACK_PALETTES[tone];
  drawMonitorStand(buf, area, pal);
  drawMonitorShell(buf, area, pal);
  drawMonitorMount(buf, area, pal);
}
