/** Opacity of something that appears (or goes away) with a room, by the room's phase and its progress (0..1). */
type PhaseFade = Readonly<Record<string, (progress: number) => number>>;

/** Props that come with a room (a hedge in front of the garden path): in while building, out while dismantling. */
export const PROP_FADE: PhaseFade = {
  building: (progress) => Math.min(1, progress * 3),
  dismantling: (progress) => 1 - Math.min(1, Math.max(0, (progress - 0.75) * 4)),
};

/** Props of an empty slot's shell: they go away while the room builds and come back while it dismantles. */
export const SHELL_FADE: PhaseFade = {
  building: (progress) => 1 - Math.min(1, progress * 3),
  dismantling: (progress) => Math.min(1, Math.max(0, (progress - 0.75) * 4)),
};

/** Below this opacity a faded prop is not worth drawing. */
export const MIN_VISIBLE_ALPHA = 0.02;
