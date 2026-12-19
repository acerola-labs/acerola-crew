// Screen-space helpers of the overlay: the world-to-screen transform and the list of boxes already taken.
import type { Camera } from '../../camera/camera.module';

/** World -> screen (CSS px) transform of the current frame. */
export class ScreenSpace {
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  /** Camera zoom of the current frame. */
  zoom = 1;

  /** Reads the transform of the frame from the camera. */
  update(camera: Camera): void {
    const dpr = camera.dpr;
    const transform = camera.transform();
    this.scale = transform.scale / dpr;
    this.offsetX = transform.ox / dpr;
    this.offsetY = transform.oy / dpr;
    this.zoom = camera.zoom;
  }

  /** Screen x (CSS px) of a world x. */
  toScreenX(worldX: number): number {
    return worldX * this.scale + this.offsetX;
  }

  /** Screen y (CSS px) of a world y. */
  toScreenY(worldY: number): number {
    return worldY * this.scale + this.offsetY;
  }
}

/** The screen boxes already taken by placed items (x, y, w, h flattened). */
export class Placement {
  private readonly boxes: number[] = [];

  /** Forgets every placed box (start of a frame). */
  clear(): void {
    this.boxes.length = 0;
  }

  /** True when the box overlaps one that is already placed. */
  overlaps(x: number, y: number, w: number, h: number): boolean {
    const boxes = this.boxes;
    for (let i = 0; i < boxes.length; i += 4) {
      if (x < boxes[i] + boxes[i + 2] && x + w > boxes[i] && y < boxes[i + 1] + boxes[i + 3] && y + h > boxes[i + 1]) return true;
    }
    return false;
  }

  /** Marks the box as taken. */
  place(x: number, y: number, w: number, h: number): void {
    this.boxes.push(x, y, w, h);
  }
}
