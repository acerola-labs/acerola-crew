// Pure zoom-level rules of the camera.
import { describe, expect, it } from 'vitest';
import { Camera, overviewFrame } from './camera.module';
import { ZOOM_MAX, ZOOM_MIN } from './constants.data';
import { nearestLevelIndex, snapToLevel, stepLevel, zoomLevels } from './camera-zoom.util';

describe('zoomLevels', () => {
  it('are sorted, unique and inside the allowed range', () => {
    const levels = zoomLevels(2, ZOOM_MIN);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    expect(new Set(levels).size).toBe(levels.length);
    expect(levels[0]).toBeGreaterThanOrEqual(ZOOM_MIN - 1e-6);
    expect(levels[levels.length - 1]).toBeLessThanOrEqual(ZOOM_MAX + 1e-6);
  });

  it('start at a lower dynamic minimum when the building is big', () => {
    expect(zoomLevels(1, 0.3)[0]).toBe(0.3);
  });
});

describe('snapping', () => {
  const levels = [1, 2, 3, 4];

  it('picks the nearest, the one below or the one above', () => {
    expect(snapToLevel(levels, 2.4, 'nearest')).toBe(2);
    expect(snapToLevel(levels, 2.6, 'nearest')).toBe(3);
    expect(snapToLevel(levels, 2.4, 'down')).toBe(2);
    expect(snapToLevel(levels, 2.4, 'up')).toBe(3);
  });

  it('stays at the ends', () => {
    expect(snapToLevel(levels, 0.1, 'down')).toBe(1);
    expect(snapToLevel(levels, 9, 'up')).toBe(4);
  });

  it('steps from the nearest level and clamps at the ends', () => {
    expect(nearestLevelIndex(levels, 2.9)).toBe(2);
    expect(stepLevel(levels, 2.9, 1)).toBe(4);
    expect(stepLevel(levels, 2.9, 5)).toBe(4);
    expect(stepLevel(levels, 1, -3)).toBe(1);
  });
});

describe('Camera', () => {
  it('centers a bound that fits entirely in the view, and clamps one that does not', () => {
    const camera = new Camera();
    camera.setView(800, 600, 1);
    camera.zoom = 1;
    camera.bounds = { x: 0, y: 0, w: 400, h: 300 };
    camera.x = 999;
    camera.y = -999;
    camera.clamp();
    expect([camera.x, camera.y]).toEqual([200, 150]);
    camera.bounds = { x: 0, y: 0, w: 2000, h: 2000 };
    camera.x = -50;
    camera.y = 5000;
    camera.clamp();
    expect([camera.x, camera.y]).toEqual([400, 1700]);
  });

  it('moves along an animation and ends at the target', () => {
    const camera = new Camera();
    camera.bounds = { x: -5000, y: -5000, w: 10000, h: 10000 };
    camera.animateTo(100, 50, 3, 0, 200);
    expect(camera.animating).toBe(true);
    camera.update(200, null, 0.016);
    expect([camera.x, camera.y, camera.zoom]).toEqual([100, 50, 3]);
    expect(camera.animating).toBe(false);
  });

  it('keeps world and screen coordinates inverse of each other', () => {
    const camera = new Camera();
    camera.setView(800, 600, 2);
    camera.x = 123;
    camera.y = 77;
    const screen = camera.worldToScreen(300, 200);
    const world = camera.screenToWorld(screen.x, screen.y);
    expect(world.x).toBeCloseTo(300, 0);
    expect(world.y).toBeCloseTo(200, 0);
  });
});

describe('overviewFrame', () => {
  it('centers the building and fits it in the free area', () => {
    const frame = overviewFrame({ x: 0, y: 0, w: 1000, h: 500 }, 1000, 800, { top: 0, right: 0, bottom: 0, left: 0 });
    expect(frame.cx).toBe(500);
    expect(frame.zoom).toBeGreaterThan(0);
    expect(frame.dy).toBe(12);
  });
});
