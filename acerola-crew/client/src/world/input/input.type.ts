// Types of the world input: what a pointer hit is and which callbacks the input reports to.

/** What lies under a screen point: an agent, a room or nothing. */
export type Hit = { type: 'agent'; id: string } | { type: 'room'; id: string } | null;

/** A point in CSS px relative to the canvas. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** What the input reports to the world: picks, clicks, hovers and camera commands. */
export interface InputHandlers {
  pick(sx: number, sy: number): Hit;
  /** Click (or tap) without dragging: what was touched and where (canvas CSS px). */
  click(hit: Hit, at: ScreenPoint): void;
  doubleClick(hit: Hit): void;
  hover(sx: number, sy: number, inside: boolean): void;
  /** The user moved the camera (cancels "follow"). */
  interact(): void;
  overview(): void;
  zoomStep(steps: number, sx?: number, sy?: number): void;
  /** (Optional) Is the office on screen? With the city scene open, the keyboard does not move the hidden camera. */
  active?(): boolean;
  /** (Optional) Does the keyboard move the camera? (In a visit, the arrows and WASD walk the visitor.) Default: yes. */
  keys?(): boolean;
}
