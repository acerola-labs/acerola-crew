// Reception elevators: animated doors (states 0..4) that open while someone gets in or out.

/** Door speed: states per second (0 -> 4 in about 0.45 s). */
const DOOR_SPEED = 9;
/** How long the door stays open after the last use. */
const HOLD_MS = 650;
/** Interval between people coming out of the same elevator. */
export const ELEVATOR_STAGGER_MS = 520;
/** Fully closed and fully open door states. */
const DOOR_CLOSED = 0;
const DOOR_OPEN = 4;
/** The door counts as open from this state on (almost fully open). */
const OPEN_THRESHOLD = 3.95;

/** One elevator of the reception: its door animation, who is using it and the queue of arrivals. */
export class Elevator {
  /** Continuous door opening, 0 (closed) .. 4 (open). */
  door = DOOR_CLOSED;
  private holdUntil = 0;
  private users = new Set<string>();
  /** Next free instant for someone to appear (arrival queue). */
  nextAppearAt = 0;

  constructor(
    readonly index: number,
    readonly spotId: string,
  ) {}

  request(id: string): void {
    this.users.add(id);
  }

  release(id: string, now: number): void {
    if (this.users.delete(id)) this.holdUntil = Math.max(this.holdUntil, now + HOLD_MS);
  }

  get load(): number {
    return this.users.size;
  }

  get isOpen(): boolean {
    return this.door >= OPEN_THRESHOLD;
  }

  get state(): number {
    return Math.max(DOOR_CLOSED, Math.min(DOOR_OPEN, Math.round(this.door)));
  }

  update(deltaSeconds: number, now: number): void {
    const wantOpen = this.users.size > 0 || now < this.holdUntil;
    this.door = Math.max(DOOR_CLOSED, Math.min(DOOR_OPEN, this.door + (wantOpen ? 1 : -1) * DOOR_SPEED * deltaSeconds));
  }

  /** Reserves a time to appear inside the elevator (staggering simultaneous arrivals). */
  reserveAppear(now: number): number {
    const startAt = Math.max(now, this.nextAppearAt);
    this.nextAppearAt = startAt + ELEVATOR_STAGGER_MS;
    return startAt;
  }

  reset(): void {
    this.users.clear();
    this.door = DOOR_CLOSED;
    this.holdUntil = 0;
    this.nextAppearAt = 0;
  }
}
