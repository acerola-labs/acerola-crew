// Renderização procedural dos personagens chibi (puro: desenha num PixelBuf).
// Folha de 24x34 px com âncora (12, 31) no centro dos pés. Em pé: cabelo a partir de y≈5,
// cabeça y 7–17, tronco 18–23, calça 24–28, sapatos 29–30. Sentado: tronco/cabeça 4px abaixo.
import type { Appearance, CharacterFrameRequest } from '../api';
import { luminance, mix, ramp, shade, type Ramp } from '../core/color';
import { PixelBuf, type Palette } from '../core/pixbuf';
import type { BufSprite } from '../core/sprite';
import { HAIR, HEAD_BASE, TEXTURED, type HeadView, type Tpl } from './hair';
import { CHAR_AX, CHAR_AY, CHAR_H, CHAR_W, HEAD_X, HEAD_Y, SEAT_DROP } from './render/geometry';
import { HAND_GESTURES } from './render/held-items';
import { type CharacterPalette, hairPaletteFor, paletteFor } from './render/palette';
import { isSeated, POSE_DURATION, POSE_FRAMES } from './render/poses';
import { buildRig, type ArmPath, type Point, type Rig } from './render/rig/build-rig';

export { CHAR_AX, CHAR_AY, CHAR_H, CHAR_W, isSeated, POSE_DURATION, POSE_FRAMES, SEAT_DROP };


/**
 * Braços cruzados de frente (pixel a pixel: com mangas compridas o pincel 2x2 some na blusa).
 * O antebraço direito da tela passa por cima (linha clara + base), o outro aparece por baixo
 * (linha escura); a mão de cima segura o braço esquerdo e bate os dedos; a de baixo espia à direita.
 */
function drawCrossedArms(dc: Dc, sleeveCol: Ramp, sleeve: number, fingersUp: boolean): void {
  const { b, p, r } = dc;
  const y = r.bodyDy;
  const sl = sleeveCol;
  const fa = sleeve < 4 ? p.skin : sl; // antebraço: pele em mangas curtas
  const sk = p.skin;
  // Tudo bem alto no peito: atrás da desk_back só ~4 px do tronco ficam à mostra.
  // Braços (ombro -> cotovelo) dos dois lados.
  for (let yy = 18; yy <= 20; yy++) {
    b.set(6, yy + y, yy === 20 ? sl.dk : sl.base);
    b.set(7, yy + y, sl.dk);
    b.set(16, yy + y, sl.base);
    b.set(17, yy + y, yy === 20 ? sl.dd : sl.dk);
  }
  // Antebraço de baixo (só a borda inferior aparece) e a mão escondida espiando à direita.
  b.hline(8, 15, 21 + y, fa.dk);
  b.set(16, 21 + y, sk.base);
  b.set(17, 21 + y, sk.dk);
  // Antebraço de cima, do cotovelo direito até a mão sobre o braço esquerdo.
  b.hline(8, 17, 19 + y, fa.lt);
  b.hline(8, 17, 20 + y, fa.base);
  b.set(17, 20 + y, fa.dk);
  b.set(12, 20 + y, fa.dk); // dobra onde os antebraços se cruzam
  // Mão sobre o braço esquerdo; nos quadros ímpares os dedos sobem (batendo).
  const hy = fingersUp ? 18 : 19;
  b.set(5, hy + y, sk.lt);
  b.set(6, hy + y, sk.base);
  b.set(5, hy + 1 + y, sk.base);
  b.set(6, hy + 1 + y, sk.dk);
  b.set(7, 19 + y, sk.base);
  b.set(7, 20 + y, sk.dk);
}

// ---------------------------------------------------------------- desenho

/** Contexto de desenho: buffer + paleta + rig. */
interface Dc {
  b: PixelBuf;
  a: Appearance;
  p: CharacterPalette;
  r: Rig;
}

function stampTpl(dc: Dc, tpl: Tpl, pal: Palette, dy: number, textured = false): void {
  const { b } = dc;
  const ox = HEAD_X + tpl.x + dc.r.leanX;
  const oy = HEAD_Y + tpl.y + dy;
  if (!textured) {
    b.stamp(tpl.rows, ox, oy, pal);
    return;
  }
  // Textura de cachos: pontilhado determinístico nas áreas de base.
  for (let r = 0; r < tpl.rows.length; r++) {
    const row = tpl.rows[r];
    for (let i = 0; i < row.length; i++) {
      let ch = row[i];
      if (ch === '.' || ch === ' ') continue;
      if (ch === 'o') {
        const k = (i * 5 + (tpl.y + r) * 3) % 7;
        if (k === 0) ch = 'd';
        else if (k === 3 && r < tpl.rows.length / 2) ch = 'h';
      }
      b.set(ox + i, oy + r, pal[ch]);
    }
  }
}

function drawHead(dc: Dc): void {
  const { p, r } = dc;
  const tpl = HEAD_BASE[r.view];
  const dy = r.bodyDy + r.headDy;
  const closed = r.eyes === 'closed' || r.eyes === 'happy';
  const half = r.eyes === 'half';
  // Semicerrado: a linha de cima vira pálpebra e a de baixo usa o tom mais escuro do olho
  // (em peles escuras eyeTop é o brilho claro, então a pupila fica com eyeBottom).
  const pupil = luminance(p.eyeTop) > 0.5 ? p.eyeBottom : p.eyeTop;
  const pal: Palette = {
    s: p.skin.base,
    S: p.skin.dk,
    L: p.skin.lt,
    e: closed ? p.skin.base : half ? shade(p.skin.base, -0.16) : p.eyeTop,
    E: closed ? shade(p.skin.base, -0.3) : half ? pupil : p.eyeBottom,
    b: p.blush,
    m: r.mouth === 'open' || r.mouth === 'wide' ? p.mouthOpen : dc.a.look === 'f' ? mix(p.mouth, '#c0505a', 0.25) : p.mouth,
    r: p.skin.dk,
  };
  dc.b.stamp(tpl.rows, HEAD_X + tpl.x + r.leanX, HEAD_Y + tpl.y + dy, pal);
  const ox = HEAD_X + tpl.x + r.leanX;
  const oy = HEAD_Y + tpl.y + dy;
  if (r.eyes === 'happy' && r.view !== 'up') {
    // Olhos de riso: arco "^" de 3 px no lugar de cada olho (a pupila vira pele).
    const ink = mix(p.skin.base, '#1d1826', 0.7);
    for (const cx of r.view === 'down' ? [4, 9] : [3]) {
      dc.b.set(ox + cx, oy + 6, ink);
      dc.b.set(ox + cx, oy + 7, p.skin.base);
      dc.b.set(ox + cx - 1, oy + 7, ink);
      dc.b.set(ox + cx + 1, oy + 7, ink);
    }
  }
  if (r.mouth === 'frown' && r.view !== 'up') {
    // Boca triste: os cantos descem 1 px (um arco virado para baixo).
    const corner = shade(p.mouth, -0.12);
    if (r.view === 'down') {
      dc.b.set(ox + 5, oy + 10, corner);
      dc.b.set(ox + 8, oy + 10, corner);
    } else dc.b.set(ox + 3, oy + 10, corner);
  }
  if (r.mouth === 'wide' && r.view !== 'up') {
    // Gargalhada: a boca abre para os lados e a língua aparece embaixo.
    const tongue = '#d8646e';
    if (r.view === 'down') {
      dc.b.set(ox + 5, oy + 9, p.mouthOpen);
      dc.b.set(ox + 8, oy + 9, p.mouthOpen);
      dc.b.set(ox + 6, oy + 10, tongue);
      dc.b.set(ox + 7, oy + 10, tongue);
    } else {
      dc.b.set(ox + 1, oy + 9, p.mouthOpen);
      dc.b.set(ox + 2, oy + 10, tongue);
    }
  }
  // Brilho na testa (luz de cima/esquerda).
  if (r.view !== 'up') dc.b.set(HEAD_X + 3 + r.leanX, HEAD_Y + 7 + dy, p.skin.lt);
}

function drawFacialHair(dc: Dc): void {
  const style = dc.a.facialHair ?? 'none';
  if (style === 'none' || dc.r.view === 'up') return;
  const { b, p, r } = dc;
  const ox = HEAD_X + r.leanX;
  const oy = HEAD_Y + r.bodyDy + r.headDy;
  const c = style === 'stubble' ? p.stubble : p.hair.base;
  const cd = style === 'stubble' ? shade(p.stubble, -0.04) : p.hair.dk;
  const put = (cx: number, cy: number, col = c) => b.set(ox + cx, oy + cy, col);
  if (r.view === 'down') {
    if (style === 'beard' || style === 'stubble') {
      for (const cx of [1, 12]) for (const cy of [10, 11]) put(cx, cy, cd);
      for (let cx = 1; cx <= 12; cx++) put(cx, 12, cx > 9 ? cd : c);
      for (let cx = 2; cx <= 11; cx++) if (cx < 6 || cx > 7) put(cx, 13, cx > 9 ? cd : c);
      for (let cx = 3; cx <= 10; cx++) put(cx, 14, cd);
      if (style === 'beard') {
        put(5, 12, p.hair.dk);
        put(8, 12, p.hair.dk);
      }
    } else if (style === 'mustache') {
      for (let cx = 5; cx <= 8; cx++) put(cx, 12, cx === 8 ? cd : c);
    } else if (style === 'goatee') {
      put(5, 13, c);
      put(8, 13, cd);
      for (let cx = 5; cx <= 8; cx++) put(cx, 14, cx > 6 ? cd : c);
    }
  } else {
    if (style === 'beard' || style === 'stubble') {
      for (const cy of [10, 11]) put(7, cy, cd);
      for (let cx = 1; cx <= 8; cx++) put(cx, 12, c);
      for (let cx = 1; cx <= 8; cx++) if (cx !== 2) put(cx, 13, cx > 5 ? cd : c);
      for (let cx = 2; cx <= 8; cx++) put(cx, 14, cd);
    } else if (style === 'mustache') {
      put(1, 12, c);
      put(2, 12, c);
      put(3, 12, cd);
    } else if (style === 'goatee') {
      put(1, 13, c);
      put(2, 14, c);
      put(3, 14, cd);
    }
  }
}

function drawHair(dc: Dc, layer: 'front' | 'back'): void {
  const style = dc.a.hairStyle;
  const set = HAIR[style]?.[dc.r.view];
  const tpl = set?.[layer];
  if (!tpl) return;
  // Boné/gorro escondem a parte de cima do cabelo.
  const pal = hairPaletteFor(dc.p, style === 'buzz');
  const pal2: Palette = { ...pal, a: dc.a.accessory === 'bow' ? dc.p.accessory.base : shade(dc.a.top, 0.05) };
  stampTpl(dc, tpl, pal2, dc.r.bodyDy + dc.r.headDy, TEXTURED.has(style));
}

function drawAccessory(dc: Dc): void {
  const { b, p, r, a } = dc;
  const ox = HEAD_X + r.leanX;
  const oy = HEAD_Y + r.bodyDy + r.headDy;
  const put = (cx: number, cy: number, col: string) => b.set(ox + cx, oy + cy, col);
  const it = p.accessory;
  const v = r.view;
  switch (a.accessory) {
    case 'glasses': {
      // Duas lentes emolduradas (o olho continua visível dentro) + ponte e hastes.
      const fr = shade(it.dk, -0.08);
      const lens = 'rgba(225,240,255,0.6)';
      if (v === 'down') {
        for (const x0 of [3, 8]) {
          put(x0, 10, fr);
          put(x0 + 1, 10, fr);
          put(x0 + 2, 10, fr);
          put(x0, 11, fr);
          put(x0 + 2, 11, lens);
        }
        for (const cx of [1, 2, 6, 7, 11, 12]) put(cx, 10, it.base);
      } else if (v === 'side') {
        put(2, 10, fr);
        put(3, 10, fr);
        put(4, 10, fr);
        put(2, 11, fr);
        put(4, 11, fr);
        for (let cx = 5; cx <= 8; cx++) put(cx, 10, it.base);
      } else {
        put(0, 10, it.dk);
        put(13, 10, it.dk);
      }
      break;
    }
    case 'sunglasses': {
      if (v === 'down') {
        for (let cx = 2; cx <= 11; cx++) put(cx, 10, '#15161c');
        for (const cx of [2, 3, 4, 5, 8, 9, 10, 11]) put(cx, 11, cx === 3 || cx === 9 ? '#5a6b8a' : '#15161c');
        put(0, 10, '#15161c');
        put(13, 10, '#15161c');
      } else if (v === 'side') {
        for (let cx = 1; cx <= 4; cx++) put(cx, 10, '#15161c');
        for (let cx = 1; cx <= 3; cx++) put(cx, 11, cx === 2 ? '#5a6b8a' : '#15161c');
        for (let cx = 5; cx <= 8; cx++) put(cx, 10, '#15161c');
      } else {
        put(0, 10, '#15161c');
        put(13, 10, '#15161c');
      }
      break;
    }
    case 'headphones': {
      if (v === 'side') {
        for (let cx = 5; cx <= 9; cx++) put(cx, 2, cx === 7 ? it.lt : it.base);
        put(4, 3, it.base);
        put(10, 3, it.dk);
        for (let cy = 4; cy <= 8; cy++) put(7, cy, it.dk);
        for (let cy = 9; cy <= 12; cy++) for (let cx = 6; cx <= 9; cx++) put(cx, cy, cy === 9 || cx === 6 ? it.lt : it.base);
        put(9, 12, it.dk);
      } else {
        for (let cx = 3; cx <= 10; cx++) put(cx, 1, cx < 6 ? it.lt : it.base);
        put(2, 2, it.base);
        put(11, 2, it.dk);
        for (let cy = 3; cy <= 8; cy++) {
          put(1, cy, it.base);
          put(12, cy, it.dk);
        }
        for (let cy = 9; cy <= 12; cy++) {
          put(0, cy, it.base);
          put(1, cy, cy === 9 ? it.lt : it.base);
          put(12, cy, it.dk);
          put(13, cy, it.dk);
        }
      }
      break;
    }
    case 'cap': {
      const brim = it.dk;
      if (v === 'down') {
        const rows = ['....oooooo....', '..oohhhhoooo..', '.ohhHhhhooood.', '.oohhhooooood.', 'bbbbbbbbbbbbbb'];
        b.stamp(rows, ox, oy + 2, { o: it.base, h: it.lt, H: it.hi, d: it.dk, b: brim });
        put(6, 3, '#f4f2ee');
        put(7, 3, '#f4f2ee');
      } else if (v === 'up') {
        const rows = ['....oooooo....', '..oohhhhoooo..', '.ohhHhhhooood.', '.oohhhooooood.', '.oooo....oodd.', '.....d..d.....'];
        b.stamp(rows, ox, oy + 2, { o: it.base, h: it.lt, H: it.hi, d: it.dk });
      } else {
        const rows = ['.....oooooo...', '...oohhhhooo..', '..ohHhhhoooood', '..ohhhooooooo.', 'bbbbbboooood..'];
        b.stamp(rows, ox - 1, oy + 2, { o: it.base, h: it.lt, H: it.hi, d: it.dk, b: brim });
      }
      break;
    }
    case 'beanie': {
      const rib = it.dk;
      const rows =
        v === 'side'
          ? ['.....ww.......', '....oooooo....', '..oohhhooooo..', '.ohhHhhoooood.', '.ohhhhooooood.', '.rrrrrrrrrrrr.']
          : ['......ww......', '....oooooo....', '..oohhhooooo..', '.ohhHhhoooood.', '.ohhhhooooood.', 'rrrrrrrrrrrrrr'];
      b.stamp(rows, ox, oy + 1, { o: it.base, h: it.lt, H: it.hi, d: it.dk, r: rib, w: '#f4f2ee' });
      for (let cx = 1; cx <= 12; cx += 2) put(cx, 6, shade(rib, -0.06));
      break;
    }
    case 'earrings': {
      if (v === 'down') {
        put(0, 12, it.base);
        put(13, 12, it.dk);
      } else if (v === 'side') put(8, 12, it.base);
      break;
    }
    case 'bow': {
      const rows = ['oo.oo', 'ohdho', '.o.o.'];
      const pal = { o: it.base, h: it.lt, d: it.dd };
      if (v === 'down') b.stamp(rows, ox + 8, oy + 2, pal);
      else if (v === 'up') b.stamp(rows, ox + 1, oy + 2, pal);
      else b.stamp(rows, ox + 7, oy + 1, pal);
      break;
    }
    case 'none':
      break;
  }
}

// ----- corpo

/** Pincel 2x2 ao longo do caminho do braço: manga até `sleeve` pontos, depois pele; mão no fim. */
function drawArm(dc: Dc, a: ArmPath, sleeveCol: Ramp, sleeve: number, dim = 0, backShadow = false): void {
  const { b, p, r } = dc;
  const pts: [number, number][] = [];
  for (let i = 0; i < a.points.length - 1; i++) {
    const [x0, y0] = a.points[i];
    const [x1, y1] = a.points[i + 1];
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
      pts.push([Math.round(x0 + ((x1 - x0) * s) / Math.max(1, steps)), Math.round(y0 + ((y1 - y0) * s) / Math.max(1, steps))]);
    }
  }
  if (a.points.length === 1) pts.push([a.points[0][0], a.points[0][1]]);
  const dy = r.bodyDy;
  const lean = r.leanX;
  const sk = dim ? ramp(shade(p.skin.base, -dim), 0.07) : p.skin;
  const sl = dim ? ramp(shade(sleeveCol.base, -dim), 0.08) : sleeveCol;
  if (backShadow) {
    // Linha de sombra atrás do braço (sobre o tronco) para separá-lo do corpo no perfil.
    const sep = shade(sleeveCol.dd, -0.06);
    for (const [x, y] of pts) {
      if (b.alpha(x + 2 + lean, y + dy) > 0) b.set(x + 2 + lean, y + dy, sep);
    }
  }
  pts.forEach(([x, y], i) => {
    const last = i === pts.length - 1;
    const isSleeve = i < sleeve && !last;
    const c = isSleeve ? sl : sk;
    b.set(x + lean, y + dy, c.base);
    b.set(x + 1 + lean, y + dy, c.dk);
    b.set(x + lean, y + 1 + dy, isSleeve && i === sleeve - 1 ? c.dk : c.base);
    b.set(x + 1 + lean, y + 1 + dy, c.dk);
  });
  const [hx, hy] = pts[pts.length - 1];
  b.set(hx + lean, hy + dy, sk.lt);
  b.set(hx + 1 + lean, hy + dy, sk.base);
  b.set(hx + lean, hy + 1 + dy, sk.base);
  b.set(hx + 1 + lean, hy + 1 + dy, sk.dk);
}

function sleeveLength(a: Appearance): number {
  switch (a.topStyle) {
    case 'tshirt':
    case 'polo':
      return 2;
    case 'blouse':
      return 3;
    default:
      return 99;
  }
}

function drawLegs(dc: Dc): void {
  const { b, p, r, a } = dc;
  const pants = p.bottom;
  const sh = p.shoes;
  const style = a.bottomStyle ?? 'pants';
  const skinLeg = style !== 'pants';
  if (r.view === 'side') {
    drawLegsSide(dc, pants, sh, skinLeg);
    return;
  }
  if (r.seated) {
    if (r.view === 'down') {
      // Colo (coxas em direção à câmera) e pontas dos sapatos.
      const y0 = 24 + r.bodyDy;
      const lapTop = style === 'skirt' ? p.bottom : pants;
      b.rect(8, y0, 8, 1, lapTop.lt);
      b.rect(8, y0 + 1, 8, 1, lapTop.base);
      b.set(15, y0, lapTop.base);
      b.set(15, y0 + 1, lapTop.dk);
      b.set(11, y0 + 1, lapTop.dk);
      if (skinLeg) {
        b.rect(9, y0 + 2, 2, 1, p.skin.base);
        b.rect(13, y0 + 2, 2, 1, p.skin.dk);
      } else {
        b.rect(8, y0 + 2, 3, 1, pants.dk);
        b.rect(13, y0 + 2, 3, 1, pants.dk);
      }
      b.rect(8, 30, 3, 1, sh.base);
      b.set(8, 30, sh.lt);
      if (r.toeTap) {
        // Ponta do pé direito no ar (o calcanhar fica no chão).
        b.rect(13, 29, 3, 1, sh.base);
        b.set(13, 29, sh.lt);
        b.set(14, 30, sh.dk);
      } else {
        b.rect(13, 30, 3, 1, sh.base);
        b.set(13, 30, sh.lt);
      }
    } else {
      const y0 = 24 + r.bodyDy;
      b.rect(8, y0, 8, 2, pants.base);
      b.rect(8, y0 + 1, 8, 1, pants.dk);
      b.set(11, y0, pants.dk);
      b.set(12, y0, pants.dk);
    }
    return;
  }
  // Em pé (frente/costas). Quadril/cintura.
  const top = 24 + r.bodyDy;
  b.rect(8, top, 8, 2, pants.base);
  b.set(15, top, pants.dk);
  b.set(15, top + 1, pants.dk);
  if (style === 'skirt') {
    b.rect(7, top + 2, 10, 1, pants.base);
    b.set(16, top + 2, pants.dk);
    b.rect(8, top + 2, 1, 1, pants.lt);
    b.set(11, top + 1, pants.dk);
    b.set(12, top + 2, pants.dk);
  }
  const leg = (x: number, dyFoot: number, shadeRight: boolean) => {
    const y1 = 28 + dyFoot;
    for (let y = top + 2; y <= y1; y++) {
      const isSkin = skinLeg && y >= top + 3;
      const c = isSkin ? p.skin : pants;
      b.set(x, y, c.base);
      b.set(x + 1, y, c.base);
      b.set(x + 2, y, shadeRight ? c.dk : c.base);
    }
    // Sapato: duas linhas, ponta clara, sola escura.
    b.rect(x, y1 + 1, 3, 1, sh.base);
    b.set(x, y1 + 1, sh.lt);
    b.rect(x, y1 + 2, 3, 1, sh.dk);
  };
  const a1 = r.view === 'up' ? r.legRight.dy : r.legLeft.dy;
  const b1 = r.view === 'up' ? r.legLeft.dy : r.legRight.dy;
  leg(8, a1, true);
  leg(13, b1, true);
  if (!skinLeg || style === 'shorts') {
    b.set(10, top + 2, pants.dk);
    b.set(13, top + 2, pants.base);
  }
}

function drawLegsSide(dc: Dc, pants: Ramp, sh: Ramp, skinLeg: boolean): void {
  const { b, p, r, a } = dc;
  const style = a.bottomStyle ?? 'pants';
  if (r.seated) {
    const y0 = 24 + r.bodyDy; // linha do quadril
    // Coxa horizontal para a frente (esquerda) e canela para baixo.
    b.rect(7, y0 - 1, 7, 2, pants.base);
    b.rect(7, y0 - 1, 6, 1, pants.lt);
    b.set(13, y0, pants.dk);
    const shin = skinLeg ? p.skin : pants;
    b.rect(7, y0 + 1, 2, 30 - (y0 + 1), shin.base);
    b.set(8, y0 + 1, shin.dk);
    if (r.toeTap) {
      // Ponta do pé levantada, calcanhar apoiado.
      b.rect(5, 29, 2, 1, sh.base);
      b.set(5, 29, sh.lt);
      b.rect(7, 30, 2, 1, sh.base);
    } else {
      b.rect(5, 30, 4, 1, sh.base);
      b.set(5, 30, sh.lt);
    }
    return;
  }
  const top = 24 + r.bodyDy;
  b.rect(9, top, 5, 2, pants.base);
  b.set(9, top, pants.lt);
  b.set(13, top, pants.dk);
  b.set(13, top + 1, pants.dk);
  if (style === 'skirt') {
    b.rect(8, top + 1, 7, 2, pants.base);
    b.set(8, top + 1, pants.lt);
    b.set(14, top + 2, pants.dk);
  }
  const leg = (dx: number, lift: number, dim: boolean) => {
    // Perna de 3px do quadril (x≈11) ao pé deslocado `dx`.
    const pc = dim ? ramp(pants.dk, 0.07) : pants;
    const sc = dim ? ramp(p.skin.dk, 0.07) : p.skin;
    const shc = dim ? ramp(sh.dk, 0.08) : sh;
    const y0 = top + 2;
    const y1 = 28 - lift;
    for (let y = y0; y <= y1; y++) {
      const tt = (y - y0) / Math.max(1, y1 - y0);
      const x = Math.round(10 + dx * tt);
      const c = skinLeg && y >= top + 3 ? sc : pc;
      b.set(x, y, c.lt);
      b.set(x + 1, y, c.base);
      b.set(x + 2, y, c.dk);
    }
    const fx = Math.round(10 + dx);
    b.rect(fx - 1, y1 + 1, 4, 1, shc.base);
    b.set(fx - 1, y1 + 1, shc.lt);
    b.rect(fx - 1, y1 + 2, 4, 1, shc.dk);
  };
  leg(r.legLeft.dx, -r.legLeft.dy, true);
  leg(r.legRight.dx, -r.legRight.dy, false);
}

function drawTorso(dc: Dc): void {
  const { b, p, r, a } = dc;
  const y = 18 + r.bodyDy;
  const t = p.top;
  const ac = p.accent;
  const lx = r.leanX;
  if (r.view === 'side') {
    // Tronco de perfil (x 8..14), frente à esquerda.
    b.rect(8 + lx, y, 7, 6, t.base);
    for (let yy = y; yy < y + 6; yy++) {
      b.set(8 + lx, yy, t.lt);
      b.set(14 + lx, yy, t.dk);
    }
    b.rect(8 + lx, y + 5, 7, 1, t.dk);
    switch (a.topStyle) {
      case 'hoodie':
        b.rect(12 + lx, y - 1, 3, 2, t.dk);
        b.set(13 + lx, y - 1, t.base);
        b.set(9 + lx, y + 1, ac.base);
        b.set(9 + lx, y + 2, ac.base);
        b.rect(9 + lx, y + 4, 4, 1, t.dk);
        break;
      case 'shirt_tie':
        b.set(9 + lx, y, t.hi);
        b.set(10 + lx, y, t.hi);
        for (let yy = y + 1; yy <= y + 4; yy++) b.set(9 + lx, yy, ac.base);
        b.set(9 + lx, y, ac.dk);
        break;
      case 'jacket':
        b.set(9 + lx, y + 1, ac.base);
        b.set(9 + lx, y + 2, ac.base);
        b.set(9 + lx, y + 3, ac.base);
        b.set(10 + lx, y, t.hi);
        break;
      case 'sweater':
        b.rect(9 + lx, y + 2, 6, 1, ac.base);
        b.rect(9 + lx, y + 5, 6, 1, t.dd);
        break;
      case 'polo':
        b.set(10 + lx, y, ac.base);
        b.set(11 + lx, y, ac.base);
        break;
      case 'blouse':
        b.set(9 + lx, y, ac.lt);
        b.set(10 + lx, y, ac.lt);
        b.set(9 + lx, y + 2, ac.base);
        b.rect(8 + lx, y + 5, 7, 1, t.dk);
        break;
      case 'tshirt':
        b.set(9 + lx, y + 2, ac.base);
        break;
    }
    drawLanyard(dc);
    return;
  }
  // Frente / costas: x 8..15.
  b.rect(8, y, 8, 6, t.base);
  for (let yy = y; yy < y + 6; yy++) {
    b.set(8, yy, t.lt);
    b.set(15, yy, t.dk);
  }
  b.rect(8, y + 5, 8, 1, t.dk);
  b.set(8, y + 5, t.base);
  const front = r.view === 'down';
  switch (a.topStyle) {
    case 'tshirt':
      b.rect(10, y, 4, 1, t.dk);
      if (front) {
        b.rect(10, y + 2, 2, 2, ac.base);
        b.set(11, y + 3, ac.dk);
      }
      break;
    case 'hoodie':
      if (front) {
        b.rect(9, y, 6, 1, t.dk);
        b.set(9, y, t.lt);
        b.set(10, y + 1, ac.lt);
        b.set(10, y + 2, ac.base);
        b.set(13, y + 1, ac.lt);
        b.set(13, y + 2, ac.base);
        b.rect(9, y + 3, 6, 2, t.dk);
        b.rect(10, y + 3, 4, 1, t.base);
      } else {
        b.rect(9, y, 6, 3, t.dk);
        b.rect(10, y, 4, 2, t.dd);
        b.rect(10, y, 4, 1, t.dk);
      }
      b.rect(8, y + 5, 8, 1, t.dd);
      break;
    case 'shirt_tie':
      if (front) {
        b.set(9, y, t.hi);
        b.set(10, y, t.hi);
        b.set(13, y, t.hi);
        b.set(14, y, t.hi);
        b.set(11, y, ac.lt);
        b.set(12, y, ac.base);
        for (let yy = y + 1; yy <= y + 4; yy++) {
          b.set(11, yy, ac.base);
          b.set(12, yy, ac.dk);
        }
        b.set(11, y + 5, ac.dk);
      } else {
        b.rect(9, y, 6, 1, t.hi);
      }
      break;
    case 'sweater':
      if (front) b.rect(10, y, 4, 1, t.dd);
      b.rect(8, y + 2, 8, 1, ac.base);
      b.set(15, y + 2, ac.dk);
      b.rect(8, y + 5, 8, 1, t.dd);
      break;
    case 'jacket':
      if (front) {
        b.rect(10, y, 4, 6, ac.base);
        b.set(13, y, ac.dk);
        for (let yy = y; yy < y + 6; yy++) b.set(13, yy, ac.dk);
        b.set(10, y, t.hi);
        b.set(13, y, t.lt);
        b.set(10, y + 1, t.lt);
        b.set(13, y + 1, t.base);
      } else {
        b.vline(11, y + 1, y + 5, t.dk);
        b.rect(9, y, 6, 1, t.lt);
      }
      break;
    case 'blouse':
      if (front) {
        b.rect(9, y, 6, 1, ac.lt);
        b.set(11, y + 1, ac.lt);
        b.set(12, y + 1, ac.base);
        b.set(11, y + 3, ac.dk);
      } else b.rect(9, y, 6, 1, ac.base);
      b.rect(7, y + 5, 10, 1, t.dk);
      b.set(7, y + 5, t.base);
      break;
    case 'polo':
      if (front) {
        b.set(9, y, ac.lt);
        b.set(10, y, ac.base);
        b.set(13, y, ac.base);
        b.set(14, y, ac.dk);
        b.set(11, y, t.dk);
        b.set(12, y, t.dk);
        b.set(11, y + 1, t.dk);
        b.set(11, y + 2, ac.lt);
      } else b.rect(9, y, 6, 1, ac.base);
      break;
  }
  drawLanyard(dc);
}

function drawLanyard(dc: Dc): void {
  const col = dc.a.lanyard;
  if (!col) return;
  const { b, r } = dc;
  const y = 18 + r.bodyDy;
  const card = '#f6f4ee';
  const lx = r.leanX;
  if (r.view === 'down') {
    b.set(10, y, col);
    b.set(13, y, col);
    b.set(10, y + 1, col);
    b.set(13, y + 1, col);
    b.set(11, y + 2, col);
    b.set(12, y + 2, col);
    b.rect(10, y + 3, 4, 3, card);
    b.rect(10, y + 3, 4, 1, shade(col, -0.05));
    b.set(11, y + 4, '#7f93b3');
    b.set(12, y + 4, '#c9d2e0');
    b.set(13, y + 5, '#d6d3cb');
  } else if (r.view === 'up') {
    b.hline(9, 14, y, col);
    b.set(9, y + 1, shade(col, -0.1));
    b.set(14, y + 1, shade(col, -0.1));
  } else {
    b.set(11 + lx, y, col);
    b.set(10 + lx, y + 1, col);
    b.set(9 + lx, y + 2, col);
    b.rect(8 + lx, y + 3, 2, 3, card);
    b.set(8 + lx, y + 3, shade(col, -0.05));
    b.set(9 + lx, y + 3, shade(col, -0.05));
  }
}

// ----- itens segurados

const MUG: readonly string[] = ['wwwo', 'cccw', 'rrrh', 'wwwh', 'www.'];
const CUP: readonly string[] = ['bbb', 'www', 'www', '.w.'];

function drawItem(dc: Dc, x: number, y: number): void {
  const { b, r } = dc;
  const it = r.held;
  const side = r.view === 'side';
  switch (it) {
    case 'coffee':
      b.stamp(MUG, x, y, { w: '#f4f2ee', c: '#6b4226', r: '#e2604f', h: '#cfcac0', o: '#f4f2ee' }, side);
      break;
    case 'water':
      b.stamp(CUP, x, y, { b: '#9ad4f5', w: '#eef6fb' });
      break;
    case 'papers':
      if (side) {
        b.rect(x, y, 2, 6, '#f6f4ee');
        b.vline(x + 1, y, y + 5, '#d9d5cb');
      } else {
        b.rect(x + 1, y - 1, 6, 6, '#e7e3d8');
        b.rect(x, y, 6, 6, '#f8f6f0');
        for (let i = 0; i < 3; i++) b.hline(x + 1, x + 3 + (i % 2), y + 1 + i * 2, '#a6b0c0');
      }
      break;
    case 'book':
      if (side) {
        b.rect(x, y, 2, 6, '#3f63a8');
        b.vline(x + 1, y + 1, y + 4, '#f2efe6');
      } else if (r.view === 'down' && r.bothHands) {
        // Livro aberto diante do peito.
        b.rect(x, y, 8, 5, '#f6f3ea');
        b.vline(x + 3, y, y + 4, '#cfc8b8');
        b.vline(x + 4, y, y + 4, '#e2dccd');
        for (let i = 0; i < 2; i++) {
          b.hline(x + 1, x + 2, y + 1 + i * 2, '#a8b0bf');
          b.hline(x + 5, x + 6, y + 1 + i * 2, '#a8b0bf');
        }
        b.hline(x, x + 7, y + 5, '#3f63a8');
      } else {
        b.rect(x, y, 5, 6, '#3f63a8');
        b.rect(x + 1, y + 1, 3, 1, '#f2c14e');
        b.vline(x + 4, y, y + 5, '#2d4a85');
      }
      break;
    case 'laptop':
      if (side) {
        b.rect(x, y, 2, 7, '#aeb6c2');
        b.vline(x, y, y + 6, '#d3d8df');
      } else {
        b.rect(x, y, 8, 5, '#b9c0cb');
        b.hline(x, x + 7, y, '#d9dee5');
        b.rect(x + 3, y + 2, 2, 1, '#eef1f5');
        b.hline(x, x + 7, y + 4, '#8d96a5');
      }
      break;
    case 'box': {
      const w = side ? 6 : 10;
      b.rect(x, y, w, 7, '#c99a5e');
      b.hline(x, x + w - 1, y, '#dcb27a');
      b.hline(x, x + w - 1, y + 6, '#a87b45');
      b.rect(x + Math.floor(w / 2) - 1, y, 2, 7, '#e8d3a8');
      b.vline(x + w - 1, y + 1, y + 5, '#b3854d');
      break;
    }
    case 'paddle':
      b.stamp(['.rr.', 'rRrr', 'rrrd', '.rd.', '.h..', '.h..'], x, y, { r: '#d64545', R: '#ef7a6a', d: '#a83232', h: '#6b4a32' }, side);
      break;
    case 'popcorn':
      b.stamp(POPCORN, x, y, POPCORN_PAL);
      break;
    case 'controller':
      b.stamp(side ? CONTROLLER_SIDE : CONTROLLER, x, y, CONTROLLER_PAL);
      break;
    case 'phone':
      b.stamp(side ? PHONE_SIDE : PHONE, x, y, PHONE_PAL);
      break;
    case 'lipstick':
      // Batom deitado, ponta vermelha para o lado da boca (de costas não aparece).
      if (r.view !== 'up') b.stamp(['rgG'], x, y, { r: '#d8365a', g: '#f0c75a', G: '#b38a2e' });
      break;
    case 'comb':
      b.stamp(['cccc', 'c.c.'], x, y, { c: '#3d4252' });
      break;
    case 'rock':
    case 'paper':
    case 'scissors':
      drawGesture(dc, it, x, y);
      break;
    case 'none':
      break;
  }
}

/** Controle de videogame (7x3): corpo grafite com brilho, direcional escuro e dois botões. */
const CONTROLLER: readonly string[] = ['.hLLLL.', 'LdLLrbL', 'cc...cc'];
const CONTROLLER_SIDE: readonly string[] = ['hLL', 'cLr'];
const CONTROLLER_PAL: Palette = { L: '#4c5263', h: '#737b8f', d: '#1d2029', r: '#e8545a', b: '#4f8fe6', c: '#363b48' };
/** Celular (3x5) com a tela azul acesa; de perfil (2x4), a borda com a tela virada para o rosto. */
const PHONE: readonly string[] = ['dDd', 'dBd', 'dbd', 'dbd', 'ddd'];
const PHONE_SIDE: readonly string[] = ['dB', 'db', 'db', 'dd'];
const PHONE_PAL: Palette = { d: '#2b2f3a', D: '#5a6172', b: '#6fbdf0', B: '#c8eaff' };

/**
 * Gestos do jokenpô em pele (L = luz, s = base, S = sombra), relativos à mão (canto do pincel 2x2).
 * De perfil apontam para a frente (esquerda); de costas usam o mesmo desenho espelhado (para a
 * direita, braço aberto para o lado); de frente aparecem diante do peito.
 */
interface GestureTpl {
  rows: readonly string[];
  dx: number;
  dy: number;
}
const GESTURE_SIDE: Readonly<Record<'rock' | 'paper' | 'scissors', GestureTpl>> = {
  // Punho redondo, maior que a mão parada.
  rock: { rows: ['.LLs', 'LsLs', 'sssS', '.SS.'], dx: -2, dy: -1 },
  // Mão aberta em leque: quatro dedos separados e o polegar para cima.
  paper: { rows: ['..L.L.', 'L.L.Ls', '.LsLss', 'LsssSS', '.SSSS.'], dx: -4, dy: -3 },
  // Indicador e médio abertos em V para a frente.
  scissors: { rows: ['L....', '.L...', '..Lss', '.SsSS', 'S....'], dx: -3, dy: -2 },
};
const GESTURE_FRONT: Readonly<Record<'rock' | 'paper' | 'scissors', GestureTpl>> = {
  rock: { rows: ['.LL.', 'LsLs', 'sSsS', '.SS.'], dx: -1, dy: -1 },
  paper: { rows: ['L.L.L', 'L.L.s', 'sLsLs', 'sssss', 'SsssS', '.SSS.'], dx: -2, dy: -4 },
  scissors: { rows: ['L...s', 'L...s', '.L.s.', '.LsS.', '.sSS.', '..S..'], dx: -2, dy: -4 },
};

function drawGesture(dc: Dc, kind: 'rock' | 'paper' | 'scissors', hx: number, hy: number): void {
  const { b, p, r } = dc;
  const pal: Palette = { L: p.skin.lt, s: p.skin.base, S: p.skin.dk };
  let rows: readonly string[];
  let x0: number;
  let flip = false;
  if (r.view === 'down') {
    const g = GESTURE_FRONT[kind];
    rows = g.rows;
    x0 = hx + g.dx;
    hy += g.dy;
  } else {
    const g = GESTURE_SIDE[kind];
    rows = g.rows;
    flip = r.view === 'up';
    // Espelhado em torno do centro da mão (o pincel ocupa hx..hx+1).
    x0 = flip ? hx - g.dx - rows[0].length + 2 : hx + g.dx;
    hy += g.dy;
  }
  b.stamp(rows, x0, hy, pal, flip);
  // Contorno próprio onde o gesto passa por cima da roupa (o contorno geral só pega o lado de fora).
  const ink = mix(p.skin.dd, '#1d2433', 0.45);
  const w = rows[0].length;
  const on = (cx: number, cy: number) => {
    if (cy < 0 || cy >= rows.length || cx < 0 || cx >= w) return false;
    const ch = rows[cy][flip ? w - 1 - cx : cx];
    return ch !== '.' && ch !== ' ';
  };
  const skins = [p.skin.lt, p.skin.base, p.skin.dk, p.skin.hi].map(hexKey);
  for (let cy = -1; cy <= rows.length; cy++) {
    for (let cx = -1; cx <= w; cx++) {
      if (on(cx, cy)) continue;
      if (!(on(cx - 1, cy) || on(cx + 1, cy) || on(cx, cy - 1) || on(cx, cy + 1))) continue;
      const X = x0 + cx;
      const Y = hy + cy;
      if (b.alpha(X, Y) < 160 || skins.includes(pixelKey(b, X, Y))) continue;
      b.set(X, Y, ink);
    }
  }
}

function hexKey(c: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  return m ? parseInt(m[1], 16) : -1;
}

function pixelKey(b: PixelBuf, x: number, y: number): number {
  const xi = x + b.ox;
  const yi = y + b.oy;
  if (!b.inside(xi, yi)) return -1;
  const i = (yi * b.w + xi) * 4;
  return (b.data[i] << 16) | (b.data[i + 1] << 8) | b.data[i + 2];
}

/**
 * Balde de pipoca (6x7, canto superior esquerdo = início da pipoca): pipocas transbordando por cima,
 * aro claro e listras verticais vermelho/branco que afinam para baixo. Luz do alto-esquerda.
 */
const POPCORN: readonly string[] = ['.pk.p.', 'kpypkK', 'aAAAAa', 'lwrwrW', 'lwrwrW', 'lwrwrW', '.wrwr.'];
const POPCORN_PAL: Palette = {
  p: '#fff9e6', // pipoca (luz)
  k: '#f3e3b8', // pipoca (sombra)
  K: '#e2cc92',
  y: '#ffd75e', // manteiga
  a: '#e9e3d6', // aro (bordas)
  A: '#fbf8f1', // aro
  l: '#ef6457', // listra vermelha iluminada (borda esquerda)
  r: '#d8413f', // listra vermelha
  w: '#f6f1e6', // listra branca
  W: '#cfc6b6', // listra branca na sombra (borda direita)
};

/** Posição do item em relação à mão (mão = último ponto do braço B, em coordenadas desenhadas). */
function itemPos(dc: Dc): Point | null {
  const { r } = dc;
  const it = r.held;
  if (it === 'none') return null;
  if (r.heldAt) return [r.heldAt[0] + r.leanX, r.heldAt[1] + r.bodyDy];
  const hand = r.armRight.points[r.armRight.points.length - 1];
  const hx = hand[0] + r.leanX;
  const hy = hand[1] + r.bodyDy;
  if (HAND_GESTURES.has(it)) return [hx, hy];
  if (r.bothHands) {
    if (r.view === 'side') return [hx - 2, hy - 3];
    const y = 18 + r.bodyDy + 1;
    if (it === 'phone') return [10, y];
    if (it === 'box') return [7, y];
    if (it === 'laptop') return [8, y + 1];
    if (it === 'book' && r.view === 'down') return [8, y + 1];
    return [9, y];
  }
  switch (it) {
    case 'coffee':
      return r.view === 'side' ? [hx - 3, hy - 3] : [hx, hy - 3];
    case 'water':
      return r.view === 'side' ? [hx - 2, hy - 3] : [hx, hy - 3];
    case 'paddle':
      return r.view === 'side' ? [hx - 2, hy - 5] : [hx + 1, hy - 4];
    case 'popcorn':
      // Segurado pela lateral do balde (a mão fica na borda de trás/esquerda).
      return r.view === 'side' ? [hx - 5, hy - 4] : [hx + 1, hy - 4];
    case 'controller':
      return r.view === 'side' ? [hx - 2, hy] : [hx - 2, hy];
    case 'phone':
      return r.view === 'side' ? [hx - 2, hy - 3] : [hx, hy - 4];
    case 'lipstick':
      return r.view === 'side' ? [hx - 2, hy + 1] : [hx - 2, hy + 1];
    case 'comb':
      return [hx - 1, hy - 2];
    default:
      return [hx, hy - 2];
  }
}

// ---------------------------------------------------------------- composição

/** Usa o mesmo rig da cabeça para acompanhar quique, cochilo e poses sentadas. */
function drawCostume(dc: Dc, costume: CharacterFrameRequest['costume']): void {
  if (!costume) return;
  const { b, r } = dc;
  const x = HEAD_X + r.leanX;
  const y = HEAD_Y + r.bodyDy + r.headDy;
  if (costume === 'santa') {
    b.rect(x + 2, y, 9, 4, '#c93945');
    b.rect(x + 4, y - 2, 5, 2, '#e95452');
    b.rect(x + 9, y - 1, 3, 3, '#a82436');
    b.rect(x + 11, y + 1, 3, 3, '#fff3d9');
    b.rect(x + 1, y + 4, 11, 2, '#fff3d9');
    b.hline(x + 2, x + 10, y + 5, '#ddd9cb');
  } else if (costume === 'witch') {
    b.rect(x + 6, y - 2, 2, 2, '#50336f');
    b.rect(x + 5, y, 4, 2, '#69428e');
    b.rect(x + 3, y + 2, 7, 3, '#50336f');
    b.hline(x + 3, x + 9, y + 4, '#e9a548');
    b.rect(x - 1, y + 5, 15, 2, '#372641');
    b.set(x + 7, y + 4, '#ffe0a3');
  } else if (costume === 'pumpkin') {
    b.rect(x + 6, y - 2, 2, 3, '#47754b');
    b.rect(x + 2, y + 1, 10, 4, '#ed963c');
    b.rect(x + 1, y + 2, 12, 3, '#dc792e');
    b.vline(x + 4, y + 1, y + 4, '#f9ae48');
    b.vline(x + 8, y + 1, y + 4, '#f9ae48');
    b.hline(x + 2, x + 11, y + 5, '#8d4930');
  } else {
    // Gola da capa: rosto e crachá continuam visíveis.
    b.rect(x, y + 12, 2, 5, '#702743');
    b.rect(x + 12, y + 12, 2, 5, '#702743');
  }
}

export function renderCharacter(req: CharacterFrameRequest): BufSprite {
  if (req.dir === 'right') {
    const left = renderCharacter({ ...req, dir: 'left' });
    return { buf: left.buf.flipped(), ax: CHAR_W - left.ax, ay: left.ay };
  }
  const view: HeadView = req.dir === 'up' ? 'up' : req.dir === 'down' ? 'down' : 'side';
  const b = new PixelBuf(CHAR_W, CHAR_H);
  const a = req.appearance;
  const dc: Dc = { b, a, p: paletteFor(a), r: buildRig(req, view) };
  const r = dc.r;
  const sleeve = sleeveLength(a);
  const sr = dc.p.top;
  const ip = itemPos(dc);

  // 1) Atrás de tudo: cabelo longo (frente), item nas costas.
  if (req.costume === 'vampire') {
    b.rect(5 + r.leanX, 18 + r.bodyDy, 14, 8, '#35283e');
    b.rect(6 + r.leanX, 19 + r.bodyDy, 12, 6, '#702743');
  }
  drawHair(dc, 'back');
  if (ip && r.heldBehind) drawItem(dc, ip[0], ip[1]);

  const headStack = () => {
    drawHead(dc);
    drawFacialHair(dc);
    drawHair(dc, 'front');
    drawAccessory(dc);
    drawCostume(dc, req.costume);
  };

  if (view !== 'side' && r.heldAt) {
    // Item em posição fixa (pipoca na pose 'wait'). De costas: balde e braços antes da cabeça (a mão
    // que vai à boca some atrás dela). De frente: cabeça, balde, braço que abraça e a mão por cima.
    drawLegs(dc);
    drawTorso(dc);
    if (view === 'up') {
      if (ip) drawItem(dc, ip[0], ip[1]);
      drawArm(dc, r.armLeft, sr, sleeve);
      drawArm(dc, r.armRight, sr, sleeve);
      headStack();
    } else {
      headStack();
      if (ip) drawItem(dc, ip[0], ip[1]);
      drawArm(dc, r.armLeft, sr, sleeve);
      drawArm(dc, r.armRight, sr, sleeve);
    }
  } else if (view === 'side') {
    drawArm(dc, r.armLeft, sr, sleeve, 0.08);
    drawLegs(dc);
    drawTorso(dc);
    drawHead(dc);
    drawFacialHair(dc);
    drawHair(dc, 'front');
    drawAccessory(dc);
    drawCostume(dc, req.costume);
    if (ip && !r.heldBehind) drawItem(dc, ip[0], ip[1]);
    drawArm(dc, r.armRight, sr, sleeve, 0, true);
  } else {
    drawLegs(dc);
    const armsBehindHead = r.view === 'up' && (req.pose === 'type' || req.pose === 'use' || req.pose === 'drink');
    drawTorso(dc);
    if (armsBehindHead) {
      drawArm(dc, r.armLeft, sr, sleeve);
      drawArm(dc, r.armRight, sr, sleeve);
    }
    const raisedHigh = (arm: ArmPath) => arm.points[arm.points.length - 1][1] < 16;
    if (r.crossedArms === null && !armsBehindHead) {
      if (!raisedHigh(r.armLeft)) drawArm(dc, r.armLeft, sr, sleeve);
      if (!raisedHigh(r.armRight) && !(ip && !r.heldBehind && r.bothHands)) drawArm(dc, r.armRight, sr, sleeve);
    }
    drawHead(dc);
    drawFacialHair(dc);
    drawHair(dc, 'front');
    drawAccessory(dc);
    drawCostume(dc, req.costume);
    // Braços cruzados por cima do cabelo comprido que cai no peito (a mão que bate fica visível).
    if (r.crossedArms !== null) drawCrossedArms(dc, sr, sleeve, r.crossedArms.fingersUp);
    if (ip && !r.heldBehind) {
      drawItem(dc, ip[0], ip[1]);
      if (r.bothHands) {
        // Mãos por cima das bordas do item.
        drawArm(dc, r.armLeft, sr, sleeve);
        drawArm(dc, r.armRight, sr, sleeve);
      }
    }
    if (!armsBehindHead && r.crossedArms === null) {
      if (raisedHigh(r.armLeft)) drawArm(dc, r.armLeft, sr, sleeve);
      if (raisedHigh(r.armRight)) drawArm(dc, r.armRight, sr, sleeve);
    }
  }
  if (r.fingerTapAt) {
    const [tx, ty] = r.fingerTapAt;
    b.set(tx + r.leanX, ty + r.bodyDy, dc.p.skin.base);
    b.set(tx + r.leanX, ty + 1 + r.bodyDy, dc.p.skin.dk);
  }
  if (r.kernelAt) {
    const [kx, ky] = r.kernelAt;
    b.set(kx + r.leanX, ky + r.bodyDy, POPCORN_PAL.p);
    b.set(kx + 1 + r.leanX, ky + r.bodyDy, POPCORN_PAL.y);
  }

  b.outline();
  if (!r.seated) b.shadow(CHAR_AX, CHAR_AY - 0.5, 6, 2, '#1c2034', 0.2);
  return { buf: b, ax: CHAR_AX, ay: CHAR_AY };
}
