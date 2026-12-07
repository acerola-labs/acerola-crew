// Seasonal costumes (Santa hat, witch hat, pumpkin head, vampire cape). They follow the head's own offsets, so they bounce, doze
// off and sit down with the character.
import type { CharacterFrameRequest } from '../../../api.type';
import { type Brush, brushAt, type DrawContext, headOrigin } from './draw-context.util';

/** A seasonal costume a frame can ask for. */
export type Costume = NonNullable<CharacterFrameRequest['costume']>;

type CostumePainter = (ctx: DrawContext) => void;

/** Paints with rectangles and lines in head coordinates. */
interface HeadPen {
  rect: (x: number, y: number, width: number, height: number, color: string) => void;
  hline: (fromX: number, toX: number, y: number, color: string) => void;
  vline: (x: number, fromY: number, toY: number, color: string) => void;
  put: Brush;
}

/** A pen whose (0, 0) is the head's origin. */
function headPen(ctx: DrawContext): HeadPen {
  const { buf, rig } = ctx;
  const [originX, originY] = headOrigin(rig);
  return {
    // quality-allow: same signature as PixelBuf.rect
    rect: (x, y, width, height, color) => buf.rect(originX + x, originY + y, width, height, color),
    hline: (fromX, toX, y, color) => buf.hline(originX + fromX, originX + toX, originY + y, color),
    vline: (x, fromY, toY, color) => buf.vline(originX + x, originY + fromY, originY + toY, color),
    put: brushAt(buf, [originX, originY]),
  };
}

const santaHat: CostumePainter = (ctx) => {
  const pen = headPen(ctx);
  pen.rect(2, 0, 9, 4, '#c93945');
  pen.rect(4, -2, 5, 2, '#e95452');
  pen.rect(9, -1, 3, 3, '#a82436');
  pen.rect(11, 1, 3, 3, '#fff3d9');
  pen.rect(1, 4, 11, 2, '#fff3d9');
  pen.hline(2, 10, 5, '#ddd9cb');
};

const witchHat: CostumePainter = (ctx) => {
  const pen = headPen(ctx);
  pen.rect(6, -2, 2, 2, '#50336f');
  pen.rect(5, 0, 4, 2, '#69428e');
  pen.rect(3, 2, 7, 3, '#50336f');
  pen.hline(3, 9, 4, '#e9a548');
  pen.rect(-1, 5, 15, 2, '#372641');
  pen.put(7, 4, '#ffe0a3');
};

const pumpkinHead: CostumePainter = (ctx) => {
  const pen = headPen(ctx);
  pen.rect(6, -2, 2, 3, '#47754b');
  pen.rect(2, 1, 10, 4, '#ed963c');
  pen.rect(1, 2, 12, 3, '#dc792e');
  pen.vline(4, 1, 4, '#f9ae48');
  pen.vline(8, 1, 4, '#f9ae48');
  pen.hline(2, 11, 5, '#8d4930');
};

/** The cape's collar rises on both sides of the face: the face and the badge stay visible. */
const vampireCollar: CostumePainter = (ctx) => {
  const pen = headPen(ctx);
  pen.rect(0, 12, 2, 5, '#702743');
  pen.rect(12, 12, 2, 5, '#702743');
};

const COSTUME_PAINTERS: Readonly<Record<Costume, CostumePainter>> = {
  santa: santaHat,
  witch: witchHat,
  pumpkin: pumpkinHead,
  vampire: vampireCollar,
};

/** Draws the costume over the head, if the frame asks for one. */
export function drawCostume(ctx: DrawContext, costume: Costume | undefined): void {
  if (costume) COSTUME_PAINTERS[costume](ctx);
}

/** The vampire's cape behind the body: drawn before everything else. */
export function drawCostumeBehindBody(ctx: DrawContext, costume: Costume | undefined): void {
  if (costume !== 'vampire') return;
  const { buf, rig } = ctx;
  buf.rect(5 + rig.leanX, 18 + rig.bodyDy, 14, 8, '#35283e');
  buf.rect(6 + rig.leanX, 19 + rig.bodyDy, 12, 6, '#702743');
}
