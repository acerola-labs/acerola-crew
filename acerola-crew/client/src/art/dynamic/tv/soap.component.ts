// The soap-opera program of the TV: warm backdrop, cuts between the two leads in close-up and the couple with hearts rising.
import type { Rect } from '../../api.type';
import { mix } from '../../core/color/color.module';
import { frac, type Pen } from '../fill.util';

/** How long each camera shot lasts, in ms. */
const SHOT_MS = 2600;
const SHOT_COUNT = 4;
const WALL_COLORS = ['#c98a6a', '#b77a62', '#d6a27c', '#8f6f9e'];
const SHADOW_COLOR = '#2b2236';

/** How a face looks: skin and hair colors, hair length, which way the eyes look (0 = to the right) and blush. */
interface Face {
  skin: string;
  hair: string;
  long: boolean;
  look: number;
  blush: boolean;
}

const HER: Pick<Face, 'skin' | 'hair'> = { skin: '#f2c3a0', hair: '#5a2f24' };
const HIM: Pick<Face, 'skin' | 'hair'> = { skin: '#c98f68', hair: '#2b2530' };

/** Where and how big a face is drawn: its center and the pixel scale (1 or 2). */
interface FaceSpot {
  cx: number;
  cy: number;
  scale: number;
}

/** Hair around the face: a long hair block behind it, the fringe on top and, for short hair, a side lock. */
function drawFaceHair(pen: Pen, spot: FaceSpot, face: Face): void {
  const { scale } = spot;
  const faceW = 6 * scale;
  const faceH = 7 * scale;
  const left = spot.cx - Math.floor(faceW / 2);
  const top = spot.cy - Math.floor(faceH / 2);
  pen.ink(face.hair);
  if (face.long) pen.rect(left - scale, top, faceW + 2 * scale, faceH + 2 * scale);
  pen.ink(face.skin);
  pen.rect(left, top + scale, faceW, faceH - scale);
  pen.rect(left + scale, top + faceH, faceW - 2 * scale, scale);
  pen.ink(face.hair).rect(left, top - scale, faceW, 2 * scale);
  if (!face.long) pen.rect(left, top + scale, scale, 2 * scale);
}

/** Eyes, optional blush and the mouth of a face. */
function drawFaceFeatures(pen: Pen, spot: FaceSpot, face: Face): void {
  const { scale } = spot;
  const left = spot.cx - Math.floor((6 * scale) / 2);
  const top = spot.cy - Math.floor((7 * scale) / 2);
  const eyeShift = face.look === 0 ? scale : 0;
  pen.ink('#2b2236');
  pen.rect(left + scale + eyeShift, top + 3 * scale, scale, scale);
  pen.rect(left + 4 * scale + eyeShift - scale, top + 3 * scale, scale, scale);
  if (face.blush) {
    const hiRes = scale > 1;
    const blushDrop = hiRes ? 1 : 0;
    pen.ink('#f08a96');
    pen.rect(left + scale - (hiRes ? 0 : 1) + eyeShift, top + 4 * scale + blushDrop, scale, 1);
    pen.rect(left + 4 * scale + eyeShift - scale + (hiRes ? 0 : 1), top + 4 * scale + blushDrop, scale, 1);
  }
  pen
    .ink('#b4475a')
    .rect(left + 2 * scale + eyeShift, top + 5 * scale, Math.max(1, scale + Math.floor(scale / 2)), Math.max(1, Math.floor(scale / 2)));
}

/** Close-up face for the soap opera. */
function drawFace(pen: Pen, spot: FaceSpot, face: Face): void {
  drawFaceHair(pen, spot, face);
  drawFaceFeatures(pen, spot, face);
}

/** A 3x3 heart. */
function drawHeart(pen: Pen, x: number, y: number): void {
  pen.rect(x, y, 1, 1);
  pen.rect(x + 2, y, 1, 1);
  pen.rect(x, y + 1, 3, 1);
  pen.rect(x + 1, y + 2, 1, 1);
}

/** The backdrop: wall, a darker baseboard and a window with late-afternoon light. */
function drawBackdrop(pen: Pen, box: Rect, wall: string): void {
  const { x, y, w, h } = box;
  const baseboard = Math.max(2, Math.floor(h / 5));
  pen.ink(wall).rect(x, y, w, h);
  pen.ink(mix(wall, SHADOW_COLOR, 0.35)).rect(x, y + h - baseboard, w, baseboard);
  const windowLeft = x + w - Math.floor(w / 3);
  pen.ink('#ffd59a').rect(windowLeft, y + 1, Math.floor(w / 4), Math.floor(h / 2));
  pen.ink(mix(wall, SHADOW_COLOR, 0.2)).rect(windowLeft + Math.floor(w / 8), y + 1, 1, Math.floor(h / 2));
}

/** What a shot needs: the screen, the pixel scale of the faces, the faces' vertical center and the time. */
interface SoapScene {
  box: Rect;
  scale: number;
  middleY: number;
  time: number;
}

/** The two leads facing each other (smaller) with hearts rising between them when `hearts` is set. */
function drawCouple(pen: Pen, scene: SoapScene, hearts: boolean): void {
  const { x, y, w, h } = scene.box;
  const coupleScale = w >= 34 ? scene.scale : 1;
  drawFace(pen, { cx: x + Math.floor(w * 0.3), cy: scene.middleY, scale: coupleScale }, { ...HER, long: true, look: 0, blush: hearts });
  drawFace(pen, { cx: x + Math.floor(w * 0.7), cy: scene.middleY, scale: coupleScale }, { ...HIM, long: false, look: 1, blush: false });
  if (!hearts) return;
  for (let i = 0; i < 2; i++) {
    const life = frac((scene.time + i * 700) / 1400);
    pen.ink(i ? '#ff7aa8' : '#ff4f7e');
    drawHeart(pen, x + Math.floor(w / 2) - 1 + (i ? 1 : -1), y + h - 3 - Math.floor(life * (h - 2)));
  }
}

/** The camera shots in order: her close-up, his close-up, the couple, the couple with hearts. */
const SOAP_SHOTS: readonly ((pen: Pen, scene: SoapScene) => void)[] = [
  (pen, scene) =>
    drawFace(
      pen,
      { cx: scene.box.x + Math.floor(scene.box.w / 2), cy: scene.middleY, scale: scene.scale },
      { ...HER, long: true, look: 0, blush: true },
    ),
  (pen, scene) =>
    drawFace(
      pen,
      { cx: scene.box.x + Math.floor(scene.box.w / 2), cy: scene.middleY, scale: scene.scale },
      { ...HIM, long: false, look: 1, blush: false },
    ),
  (pen, scene) => drawCouple(pen, scene, false),
  (pen, scene) => drawCouple(pen, scene, true),
];

/** Soap opera: warm backdrop, cuts between the two leads in close-up and the couple with hearts rising. */
export function drawSoap(pen: Pen, box: Rect, time: number, seed: number): void {
  const { y, h } = box;
  const shot = Math.floor((time + (seed % 97) * 31) / SHOT_MS) % SHOT_COUNT;
  drawBackdrop(pen, box, WALL_COLORS[seed % 4]);
  const scale = h >= 13 ? 2 : 1;
  SOAP_SHOTS[shot](pen, { box, scale, middleY: y + Math.floor(h / 2) + (scale > 1 ? 1 : 0), time });
}
