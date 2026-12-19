// "Click again to confirm": remembers what is waiting for the second click and forgets it after a while.

/** The thing that asked for confirmation, until it is confirmed, reset or the time runs out. */
export class ConfirmTimer<T> {
  /** What waits for the second click (null = nothing). */
  value: T | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** Starts waiting for the second click on `value`; `onExpire` runs if it does not come within `delayMs`. */
  arm(value: T, delayMs: number, onExpire: () => void): void {
    this.reset();
    this.value = value;
    this.timer = setTimeout(() => {
      this.reset();
      onExpire();
    }, delayMs);
  }

  /** Stops waiting. */
  reset(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.value = null;
  }
}
