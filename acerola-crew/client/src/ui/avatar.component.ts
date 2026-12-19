// Agent avatars for the UI: generated once by the art module and reused as a data URL.
import { partsKey } from '../../../shared/appearance/appearance.module';
import type { AgentInfo } from '../../../shared/types.type';
import { avatarCanvas } from '../art/art.module';
import { h } from './dom.component';

/** An avatar image ready to use: its data URL and size. */
interface AvatarData {
  url: string;
  w: number;
  h: number;
}

const cache = new Map<string, AvatarData>();

/** The fields of an agent that decide how its avatar looks. */
type AvatarSource = Pick<AgentInfo, 'seed' | 'look' | 'kind' | 'parts'>;

/** Image of the agent's avatar at `scale`, built on the first request and cached after. */
function avatarData(agent: AvatarSource, scale: number): AvatarData {
  const key = `${agent.seed}|${agent.look}|${agent.kind}|${scale}|${partsKey(agent.parts)}`;
  let entry = cache.get(key);
  if (!entry) {
    const canvas = avatarCanvas(agent.seed, { look: agent.look, sub: agent.kind === 'sub', scale, parts: agent.parts });
    entry = { url: canvas.toDataURL('image/png'), w: canvas.width, h: canvas.height };
    cache.set(key, entry);
  }
  return entry;
}

/** The avatar sizes the UI uses. */
export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

/** Integer scale of the art module for each size (pixels always crisp). */
const SCALE: Record<AvatarSize, number> = { xs: 1, sm: 2, md: 2, lg: 4 };

/** Avatar frame (box with background) + image at natural size, aligned by the shoulders. */
export function createAvatar(agent: AvatarSource, size: AvatarSize): HTMLElement {
  const box = createAvatarPlaceholder(size);
  updateAvatar(box, agent, size);
  return box;
}

/** Empty frame (unknown agent); `updateAvatar` fills it later. */
export function createAvatarPlaceholder(size: AvatarSize): HTMLElement {
  return h('span', { class: `ui-avatar ui-avatar--${size}`, attrs: { 'aria-hidden': 'true' } });
}

/** Updates the avatar only if the look (seed, look, parts) changed. */
export function updateAvatar(box: HTMLElement, agent: AvatarSource, size: AvatarSize): void {
  const signature = `${agent.seed}|${agent.look}|${agent.kind}|${partsKey(agent.parts)}`;
  if (box.dataset.sig === signature) return;
  box.dataset.sig = signature;
  let image = box.querySelector('img');
  if (!image) {
    image = h('img', { attrs: { alt: '', draggable: 'false', decoding: 'async' } });
    box.append(image);
  }
  try {
    const data = avatarData(agent, SCALE[size]);
    image.width = data.w;
    image.height = data.h;
    image.src = data.url;
  } catch (err) {
    // The art may still be under construction; the empty frame stays readable.
    console.warn('[ui] failed to build the avatar', err);
  }
}
