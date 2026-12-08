// Pixel-art particles (world px): popcorn jumping out of the bucket, party confetti, the rain from the little cloud when a shell
// fails, flying coins (paid bet) and sparkles (mirror). Fixed pool in typed arrays: nothing is allocated per frame.
import { CONFETTI_COLORS, DRAG, GRAVITY, ParticleKind, SPARKLE_COLORS } from './particle-kind.data';
import { PARTICLE_PAINTERS } from './particle-painters.module';

/** Default number of particles the pool holds. */
const DEFAULT_CAPACITY = 600;
/** Longest simulation step, in seconds (a stalled frame must not teleport the particles). */
const MAX_STEP_SECONDS = 0.1;
/** Fastest a confetti piece falls (px/s): it floats down flat, swaying. */
const CONFETTI_TERMINAL_SPEED = 38;
/** Range of a particle's own phase (about one turn, in radians; kept as the original literal). */
const PHASE_RANGE = 6.283;
/** Margin, in px, outside the viewport where particles are still painted. */
const CULL_MARGIN = 2;

/** What a new particle starts with. */
interface ParticleSeed {
  kind: ParticleKind;
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  /** Lifetime in seconds. */
  life: number;
  /** Index into the kind's color list. */
  color?: number;
}

/** Fixed-capacity particle pool with its own physics and painting. */
export class Particles {
  readonly cap: number;
  private size = 0;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly velocitiesX: Float32Array;
  private readonly velocitiesY: Float32Array;
  private readonly ages: Float32Array;
  private readonly lives: Float32Array;
  /** Each particle's own phase (confetti sway, coin spin). */
  private readonly phases: Float32Array;
  private readonly kinds: Uint8Array;
  private readonly colors: Uint8Array;
  /** Every column of the pool, to move a particle between slots in one loop. */
  private readonly columns: (Float32Array | Uint8Array)[];

  constructor(cap = DEFAULT_CAPACITY) {
    this.cap = cap;
    this.xs = new Float32Array(cap);
    this.ys = new Float32Array(cap);
    this.velocitiesX = new Float32Array(cap);
    this.velocitiesY = new Float32Array(cap);
    this.ages = new Float32Array(cap);
    this.lives = new Float32Array(cap);
    this.phases = new Float32Array(cap);
    this.kinds = new Uint8Array(cap);
    this.colors = new Uint8Array(cap);
    this.columns = [this.xs, this.ys, this.velocitiesX, this.velocitiesY, this.ages, this.lives, this.phases, this.kinds, this.colors];
  }

  /** How many particles are alive. */
  get count(): number {
    return this.size;
  }

  /** Adds a particle (ignored if the pool is full). */
  private spawn(seed: ParticleSeed): void {
    if (this.size >= this.cap) return;
    const slot = this.size++;
    this.kinds[slot] = seed.kind;
    this.xs[slot] = seed.x;
    this.ys[slot] = seed.y;
    this.velocitiesX[slot] = seed.velocityX;
    this.velocitiesY[slot] = seed.velocityY;
    this.ages[slot] = 0;
    this.lives[slot] = Math.max(0.01, seed.life);
    this.phases[slot] = Math.random() * PHASE_RANGE;
    this.colors[slot] = seed.color ?? 0;
  }

  /** A kernel of popcorn jumps out of the bucket: a short arc up, then it falls back. */
  popcorn(x: number, y: number): void {
    const velocityY = -(62 + Math.random() * 26);
    this.spawn({
      kind: ParticleKind.Popcorn,
      x: x + (Math.random() * 4 - 2),
      y,
      velocityX: Math.random() * 28 - 14,
      velocityY,
      life: (-2 * velocityY) / GRAVITY[ParticleKind.Popcorn] + 0.05,
    });
  }

  /** Burst of colored confetti from (x, y). */
  confetti(x: number, y: number, count = 42): void {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const speed = 55 + Math.random() * 70;
      this.spawn({
        kind: ParticleKind.Confetti,
        x: x + (Math.random() * 6 - 3),
        y,
        velocityX: Math.cos(angle) * speed,
        velocityY: Math.sin(angle) * speed,
        life: 1.3 + Math.random() * 0.9,
        color: Math.floor(Math.random() * CONFETTI_COLORS.length),
      });
    }
  }

  /** A confetti piece falling from above (room party): sways in the air and vanishes after falling about `fall` px. */
  confettiFall(x: number, y: number, fall: number): void {
    this.spawn({
      kind: ParticleKind.Confetti,
      x,
      y,
      velocityX: Math.random() * 24 - 12,
      velocityY: 8 + Math.random() * 16,
      life: Math.max(0.3, fall / 34) * (0.85 + Math.random() * 0.3),
      color: Math.floor(Math.random() * CONFETTI_COLORS.length),
    });
  }

  /** A raindrop falling `fall` px from (x, y). */
  rain(x: number, y: number, fall: number): void {
    const speed = 32;
    this.spawn({ kind: ParticleKind.Rain, x, y, velocityX: 0, velocityY: speed, life: Math.max(0.05, fall / speed) });
  }

  /**
   * Coins in an arc from (fromX, fromY) to (toX, toY): each one is a ballistic throw that reaches the target at the end of its
   * life (some sooner, some later, like a handful thrown).
   */
  // quality-allow: positional signature called by renderer.component.ts (converted by another agent)
  coins(fromX: number, fromY: number, toX: number, toY: number, count = 7): void {
    const gravity = GRAVITY[ParticleKind.Coin];
    for (let i = 0; i < count; i++) {
      const flight = 0.55 + i * 0.07 + Math.random() * 0.06;
      const targetX = toX + (Math.random() * 6 - 3);
      const targetY = toY + (Math.random() * 3 - 1);
      const startX = fromX + (Math.random() * 4 - 2);
      this.spawn({
        kind: ParticleKind.Coin,
        x: startX,
        y: fromY,
        velocityX: (targetX - startX) / flight,
        velocityY: (targetY - fromY) / flight - 0.5 * gravity * flight,
        life: flight,
      });
    }
  }

  /** Sparkles rising around (x, y). */
  sparkle(x: number, y: number, count = 9): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const radius = 5 + Math.random() * 6;
      this.spawn({
        kind: ParticleKind.Sparkle,
        x: x + Math.cos(angle) * radius,
        y: y + Math.sin(angle) * radius * 0.8 - 6,
        velocityX: Math.cos(angle) * 6,
        velocityY: -10 - Math.random() * 8,
        life: 0.8 + Math.random() * 0.6,
        color: Math.floor(Math.random() * SPARKLE_COLORS.length),
      });
    }
  }

  /** Advances the simulation by `seconds` (clamped to a sane step) and drops the particles that lived out their life. */
  update(seconds: number): void {
    const step = Math.min(MAX_STEP_SECONDS, Math.max(0, seconds));
    let slot = 0;
    while (slot < this.size) {
      this.ages[slot] += step;
      if (this.ages[slot] >= this.lives[slot]) {
        this.remove(slot);
        continue;
      }
      this.integrate(slot, step);
      slot++;
    }
  }

  /** Moves one particle: gravity, drag, the confetti fall-speed cap, then position. */
  private integrate(slot: number, step: number): void {
    const kind = this.kinds[slot] as ParticleKind;
    this.velocitiesY[slot] += GRAVITY[kind] * step;
    if (DRAG[kind]) this.velocitiesX[slot] *= Math.max(0, 1 - DRAG[kind] * step);
    // confetti: limited fall (floats down flat, swaying)
    if (kind === ParticleKind.Confetti && this.velocitiesY[slot] > CONFETTI_TERMINAL_SPEED)
      this.velocitiesY[slot] = CONFETTI_TERMINAL_SPEED;
    this.xs[slot] += this.velocitiesX[slot] * step;
    this.ys[slot] += this.velocitiesY[slot] * step;
  }

  /** Paints the particles visible inside the rectangle (world px). */
  // quality-allow: positional signature called by renderer.component.ts (converted by another agent)
  draw(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number, now: number): void {
    if (!this.size) return;
    for (let slot = 0; slot < this.size; slot++) {
      const x = Math.round(this.xs[slot]);
      const y = Math.round(this.ys[slot]);
      if (x < left - CULL_MARGIN || x > right + CULL_MARGIN || y < top - CULL_MARGIN || y > bottom + CULL_MARGIN) continue;
      const lifeLeft = 1 - this.ages[slot] / this.lives[slot];
      PARTICLE_PAINTERS[this.kinds[slot] as ParticleKind]({
        ctx,
        x,
        y,
        lifeLeft,
        now,
        phase: this.phases[slot],
        colorIndex: this.colors[slot],
      });
    }
    ctx.globalAlpha = 1;
  }

  /** Drops every particle. */
  clear(): void {
    this.size = 0;
  }

  /** Removes a particle by swapping in the last one (order does not matter). */
  private remove(slot: number): void {
    const last = --this.size;
    if (slot === last) return;
    for (const column of this.columns) column[slot] = column[last];
  }
}
