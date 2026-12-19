// Motion helpers for DOM elements: the reduced-motion check plus the enter and leave animations of list items.

/** Duration in ms of the leave animation unless the caller picks another. */
const DEFAULT_LEAVE_MS = 260;
/** Easing curve shared by the leave animation. */
const LEAVE_EASING = 'cubic-bezier(.4,0,.2,1)';
/** Where the leave animation turns from "fade out" to "collapse" (fraction of its duration). */
const LEAVE_FADE_END = 0.55;
/** How far, in px, a leaving element slides to the left. */
const LEAVE_SLIDE_PX = 10;
/** Class that marks a freshly created element during its enter animation. */
const ENTERING_CLASS = 'is-entering';

/** Whether the user asked the system for less motion (false where `matchMedia` does not exist). */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Keyframes of the leave animation: fade, slide left, then collapse the height and the spacing. */
function leaveKeyframes(height: number): Keyframe[] {
  const slid = `translateX(-${LEAVE_SLIDE_PX}px)`;
  return [
    { opacity: 1, height: `${height}px`, transform: 'translateX(0)' },
    { opacity: 0, height: `${height}px`, transform: slid, offset: LEAVE_FADE_END },
    { opacity: 0, height: '0px', marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px', transform: slid },
  ];
}

/** Whether the element can play the leave animation right now. */
function canAnimateLeave(element: HTMLElement): boolean {
  return !prefersReducedMotion() && typeof element.animate === 'function' && element.isConnected;
}

/** Animates the exit (fade + height collapse) and then calls `done`; without animation support `done` runs at once. */
export function animateOut(element: HTMLElement, done: () => void, durationMs = DEFAULT_LEAVE_MS): void {
  if (!canAnimateLeave(element)) {
    done();
    return;
  }
  const height = element.offsetHeight;
  element.style.overflow = 'hidden';
  element.style.pointerEvents = 'none';
  const animation = element.animate(leaveKeyframes(height), { duration: durationMs, easing: LEAVE_EASING, fill: 'forwards' });
  animation.onfinish = done;
  animation.oncancel = done;
}

/** Marks a freshly created element for the enter animation (the class is removed when it ends). */
export function markEntering(element: HTMLElement): void {
  if (prefersReducedMotion()) return;
  element.classList.add(ENTERING_CLASS);
  element.addEventListener('animationend', () => element.classList.remove(ENTERING_CLASS), { once: true });
}
