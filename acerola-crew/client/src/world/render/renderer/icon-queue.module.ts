import type { ArtModule, IconName, Sprite } from '../../../art/api.type';
import { countBadge, fallbackIcon } from '../shell-sprites.component';

/** No more icons than this are queued in one frame. */
const MAX_ICONS = 256;

/** An icon waiting to be drawn above a head. */
export interface QueuedIcon {
  x: number;
  y: number;
  name: IconName;
  /** Pixels the icon is lifted by its little bounce. */
  bounce: number;
  alpha: number;
  /** "xN" count shown beside the icon when more than one shell is running (0 or 1 = none). */
  badge: number;
}

/** The icon sprite for a name: the art's, or a stand-in when the art has none yet. */
export function iconSprite(art: ArtModule, name: IconName): Sprite | null {
  try {
    const sprite = art.iconSprite(name);
    if (sprite && sprite.canvas.width > 0) return sprite;
  } catch {
    // the art does not have this icon yet
  }
  return fallbackIcon(name);
}

/** The icons above the heads: collected while the characters are drawn, painted at the end (over the darkness). */
export class IconQueue {
  private readonly icons: QueuedIcon[] = [];
  private count = 0;

  /** Empties the queue for a new frame (the entries are reused). */
  reset(): void {
    this.count = 0;
  }

  /** Queues an icon. */
  push(icon: QueuedIcon): void {
    if (this.count >= MAX_ICONS) return;
    let slot = this.icons[this.count];
    if (!slot) this.icons[this.count] = slot = { x: 0, y: 0, name: icon.name, bounce: 0, alpha: 1, badge: 0 };
    slot.x = icon.x;
    slot.y = icon.y;
    slot.name = icon.name;
    slot.bounce = icon.bounce;
    slot.alpha = icon.alpha;
    slot.badge = icon.badge;
    this.count++;
  }

  /** Paints every queued icon (and its count badge). */
  draw(ctx: CanvasRenderingContext2D, art: ArtModule): void {
    for (let i = 0; i < this.count; i++) {
      const icon = this.icons[i];
      const sprite = iconSprite(art, icon.name);
      if (!sprite) continue;
      ctx.globalAlpha = icon.alpha;
      const left = Math.round(icon.x - sprite.ax);
      const top = Math.round(icon.y - sprite.ay - icon.bounce);
      ctx.drawImage(sprite.canvas, left, top);
      if (icon.badge > 1) {
        const badge = countBadge(icon.badge);
        ctx.drawImage(badge.canvas, left + sprite.canvas.width - 1, top + sprite.canvas.height - badge.ay + 1);
      }
    }
    ctx.globalAlpha = 1;
  }
}
