// The kanban board on the wall: three columns (to do / doing / done) with post-its that appear per task status.
import type { Rect } from '../api.type';
import { mix } from '../core/color/color.module';
import { clipTo, Pen, roundedRect, type Ctx } from './fill.util';

/** Status of a task shown on the board. */
type NoteStatus = 'pending' | 'in_progress' | 'completed';

/** A task as the board needs it. */
interface BoardItem {
  status: NoteStatus;
}

/** The two alternating post-it colors of each status. */
const NOTE_COLORS: Readonly<Record<NoteStatus, readonly [string, string]>> = {
  pending: ['#ffe27a', '#ffd0a8'],
  in_progress: ['#8fd0ff', '#a9e0ff'],
  completed: ['#9be59b', '#b8efb0'],
};

/** Which column each status goes in. */
const COLUMN_OF: Readonly<Record<NoteStatus, number>> = { pending: 0, in_progress: 1, completed: 2 };

const COLUMN_HEADERS = ['#f2b33d', '#3f7fd8', '#3fae5c'];
const COLUMN_COUNT = COLUMN_HEADERS.length;
const NOTE_WIDTH = 4;
const NOTE_HEIGHT = 3;

/** One post-it: its top-left corner, status and position in its column (the position picks the color and the blink). */
interface Note {
  x: number;
  y: number;
  status: NoteStatus;
  index: number;
}

/** Draws a post-it with its shadow edge and scribble; done ones get a green tick, doing ones blink a highlight. */
function drawNote(pen: Pen, note: Note, time: number): void {
  const color = NOTE_COLORS[note.status][note.index % 2];
  pen.ink(color).rect(note.x, note.y, NOTE_WIDTH, NOTE_HEIGHT);
  pen.ink(mix(color, '#7a6a4a', 0.25)).rect(note.x, note.y + 2, NOTE_WIDTH, 1);
  pen.ink(mix(color, '#2b2f3b', 0.35)).rect(note.x + 1, note.y + 1, 2, 1);
  if (note.status === 'completed') pen.ink('#2e8a46').rect(note.x + 3, note.y, 1, 1);
  if (note.status === 'in_progress' && Math.floor(time / 600 + note.index) % 2 === 0)
    pen.ink('#e8f6ff').rect(note.x, note.y, NOTE_WIDTH, 1);
}

/** The colored header of every column and the thin dividers between them. */
function drawColumns(pen: Pen, box: Rect, columnWidth: number): void {
  const { x, y, h } = box;
  for (let column = 0; column < COLUMN_COUNT; column++) {
    pen.ink(COLUMN_HEADERS[column]).rect(x + column * columnWidth + 1, y, columnWidth - 2, 1);
    if (column > 0) pen.ink('#e1e6ec').rect(x + column * columnWidth - 1, y + 2, 1, h - 3);
  }
}

/** Paints the kanban board's post-its inside `area`; a column that overflows shows dots at its foot instead of more notes. */
export function drawBoard(ctx: Ctx, area: Rect, items: readonly BoardItem[], time: number): void {
  const box = roundedRect(area);
  const { x, y, w, h } = box;
  clipTo(x, y, w, h);
  const pen = new Pen(ctx);
  const columnWidth = Math.floor(w / COLUMN_COUNT);
  drawColumns(pen, box, columnWidth);
  const notesPerRow = columnWidth >= 11 ? 2 : 1;
  const counts = [0, 0, 0];
  for (const item of items) {
    const column = COLUMN_OF[item.status];
    if (column === undefined) continue;
    const index = counts[column]++;
    const noteX = x + column * columnWidth + 1 + (index % notesPerRow) * 5;
    const noteY = y + 2 + Math.floor(index / notesPerRow) * 4;
    if (noteY + NOTE_HEIGHT <= y + h) drawNote(pen, { x: noteX, y: noteY, status: item.status, index }, time);
    else if (index % notesPerRow === 0)
      pen.ink('#9aa4b2').rect(x + column * columnWidth + Math.floor(columnWidth / 2) - 1, y + h - 1, 3, 1);
  }
}
