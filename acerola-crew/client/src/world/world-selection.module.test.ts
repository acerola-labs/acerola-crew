// Hit-testing and selection rules of the world, over a minimal fake state.
import { describe, expect, it, vi } from 'vitest';
import { TILE } from '../art/api.type';
import { pick, roomAtWorld, sameSelection, setSelection } from './world-selection.module';
import type { WorldState } from './world-state.type';

interface FakeRoom {
  id: string;
  present: boolean;
  ghost: boolean;
  layout: { rect: { x: number; y: number; w: number; h: number } };
}

/** A state with one visible agent head at world (100, 100)-(110, 120) and two rooms, one of them a ghost. */
function fakeState(): WorldState {
  const rooms = new Map<string, FakeRoom>([
    ['room-a', { id: 'room-a', present: true, ghost: false, layout: { rect: { x: 0, y: 0, w: 4, h: 4 } } }],
    ['room-ghost', { id: 'room-ghost', present: true, ghost: true, layout: { rect: { x: 10, y: 0, w: 4, h: 4 } } }],
  ]);
  const heads = new Map([
    ['agent-1', { visible: true, bx: 100, by: 100, bw: 10, bh: 20, depth: 1 }],
    ['agent-2', { visible: true, bx: 105, by: 100, bw: 10, bh: 20, depth: 5 }],
    ['agent-hidden', { visible: false, bx: 0, by: 0, bw: 100, bh: 100, depth: 9 }],
  ]);
  return {
    camera: { zoom: 1, screenToWorld: (x: number, y: number) => ({ x, y }), follow: 'someone' },
    renderer: { heads },
    sim: { rooms },
    options: { followSelected: false },
    selection: null,
    listeners: { select: new Set(), hover: new Set() },
  } as unknown as WorldState;
}

describe('sameSelection', () => {
  it('compares by type and id, and treats two nulls as the same', () => {
    expect(sameSelection(null, null)).toBe(true);
    expect(sameSelection({ type: 'agent', id: 'a' }, { type: 'agent', id: 'a' })).toBe(true);
    expect(sameSelection({ type: 'agent', id: 'a' }, { type: 'room', id: 'a' })).toBe(false);
    expect(sameSelection({ type: 'agent', id: 'a' }, null)).toBe(false);
  });
});

describe('pick', () => {
  it('picks the agent drawn in front when head boxes overlap', () => {
    expect(pick(fakeState(), 107, 110)).toEqual({ type: 'agent', id: 'agent-2' });
  });

  it('accepts a few px of slack around a head box', () => {
    expect(pick(fakeState(), 98, 110)).toEqual({ type: 'agent', id: 'agent-1' });
  });

  it('ignores hidden heads and falls back to the room under the point', () => {
    expect(pick(fakeState(), TILE, TILE)).toEqual({ type: 'room', id: 'room-a' });
  });

  it('ignores ghost rooms and empty ground', () => {
    const state = fakeState();
    expect(roomAtWorld(state, { x: 11 * TILE, y: TILE })).toBeNull();
    expect(pick(state, 50 * TILE, 50 * TILE)).toBeNull();
  });
});

describe('setSelection', () => {
  it('tells the listeners only when the selection really changed', () => {
    const state = fakeState();
    const listener = vi.fn();
    state.listeners.select.add(listener);
    setSelection(state, { type: 'room', id: 'room-a' });
    setSelection(state, { type: 'room', id: 'room-a' });
    expect(listener).toHaveBeenCalledTimes(1);
    setSelection(state, null);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('follows the selected agent only when "follow selected" is on', () => {
    const state = fakeState();
    setSelection(state, { type: 'agent', id: 'agent-1' });
    expect(state.camera.follow).toBe('someone');
    state.options = { ...state.options, followSelected: true };
    setSelection(state, { type: 'agent', id: 'agent-1' });
    expect(state.camera.follow).toBe('agent-1');
    setSelection(state, { type: 'room', id: 'room-a' });
    expect(state.camera.follow).toBeNull();
  });
});
