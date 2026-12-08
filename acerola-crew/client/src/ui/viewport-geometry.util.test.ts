import { describe, expect, it } from 'vitest';
import { toastPlace, type PanelGeometry } from './viewport-geometry.util';

const geometry: PanelGeometry = {
  vw: 1440,
  vh: 900,
  topBottom: 64,
  sideRight: 314,
  drawerLeft: 1050,
  drawerTop: 74,
  drawerSheet: false,
  feedOpenH: 200,
  feedClosedH: 38,
  feedMargin: 10,
};
const insets = { top: 72, right: 0, bottom: 218, left: 322 };

describe('toastPlace', () => {
  it('goes in the corner beside the feed when there is room, never wider than the default', () => {
    expect(toastPlace(insets, geometry, 820)).toEqual({ bottom: 10, width: 344 });
    expect(toastPlace(insets, geometry, 1100)).toEqual({ bottom: 10, width: 320 });
  });

  it('goes above the feed when the corner is too narrow', () => {
    expect(toastPlace(insets, geometry, 1200)).toEqual({ bottom: 218, width: 344 });
  });

  it('goes above the details sheet on a phone and stays left of the drawer', () => {
    const phone = { ...geometry, vw: 390, drawerSheet: true };
    expect(toastPlace({ top: 72, right: 0, bottom: 408, left: 0 }, phone, 100)).toEqual({ bottom: 408, width: 344 });
    expect(toastPlace({ top: 72, right: 300, bottom: 218, left: 322 }, { ...geometry, vw: 700 }, 690)).toEqual({ bottom: 218, width: 240 });
  });
});
