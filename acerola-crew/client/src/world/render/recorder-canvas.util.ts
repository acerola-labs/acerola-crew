// Test support: a recording stand-in for the canvas 2D API. Every call and every property assignment is appended to a log,
// so a hash of the log pins exactly what a drawing function paints (order, numbers, styles).
import { createHash } from 'node:crypto';
import { vi } from 'vitest';

/** Width reported by the fake `measureText` per character. */
const MEASURE_CHAR_WIDTH = 5;
/** Divisor that maps a 32-bit unsigned integer into [0, 1). */
const UINT32_RANGE = 4294967296;

/** Whether a value is an object with the given property. */
const hasProperty = (value: unknown, name: string): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && name in value;

/** Formats one call argument so that numbers keep their exact floating-point text. */
function describeArgument(value: unknown): string {
  if (hasProperty(value, 'data'))
    return `image(${createHash('sha1')
      .update(value.data as Uint8ClampedArray)
      .digest('hex')})`;
  if (hasProperty(value, 'width') && hasProperty(value, 'height'))
    return `canvas#${String(value.recordId ?? '?')}(${String(value.width)}x${String(value.height)})`;
  return typeof value === 'function' ? 'fn' : String(value);
}

/** A recording gradient: color stops go to the log. */
function recordingGradient(log: string[], label: string): unknown {
  return { addColorStop: (offset: number, color: string) => log.push(`${label}.stop(${offset},${color})`) };
}

/** Builds a recording 2D context whose log lines start with `prefix`. */
export function recordingContext(log: string[], prefix: string, canvas: unknown): CanvasRenderingContext2D {
  const state = new Map<string, unknown>([['canvas', canvas]]);
  let gradientCount = 0;
  const methods: Record<string, (...args: unknown[]) => unknown> = {};
  const target = new Proxy(methods, {
    get(_target, name: string) {
      if (state.has(name)) return state.get(name);
      return (...args: unknown[]) => {
        log.push(`${prefix}${name}(${args.map(describeArgument).join(',')})`);
        if (name === 'createRadialGradient' || name === 'createLinearGradient')
          return recordingGradient(log, `${prefix}gradient${gradientCount++}`);
        if (name === 'measureText') return { width: String(args[0]).length * MEASURE_CHAR_WIDTH };
        if (name === 'getImageData')
          return { data: new Uint8ClampedArray(Number(args[2]) * Number(args[3]) * 4), width: args[2], height: args[3] };
        return undefined;
      };
    },
    set(_target, name: string, value: unknown) {
      state.set(name, value);
      log.push(`${prefix}${name}=${describeArgument(value)}`);
      return true;
    },
  });
  return target as unknown as CanvasRenderingContext2D;
}

/** Creates a fake canvas element whose context logs into `log`; `id` identifies it in the log. */
export function recordingCanvas(log: string[], id: number): HTMLCanvasElement {
  const canvas: { width: number; height: number; recordId: number; getContext?: () => unknown } = { width: 0, height: 0, recordId: id };
  let context: CanvasRenderingContext2D | undefined;
  canvas.getContext = () => (context ??= recordingContext(log, `c${id}:`, canvas));
  return canvas as unknown as HTMLCanvasElement;
}

/** Replaces `document.createElement` and `ImageData` with recording fakes; returns the log. Undo with `vi.unstubAllGlobals()`. */
export function stubCanvasGlobals(): string[] {
  const log: string[] = [];
  let created = 0;
  vi.stubGlobal('document', { createElement: () => recordingCanvas(log, ++created) });
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  return log;
}

/** SHA-1 of a text. */
export function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex');
}

/** Seeded pseudo-random generator (mulberry32) in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / UINT32_RANGE;
  };
}
