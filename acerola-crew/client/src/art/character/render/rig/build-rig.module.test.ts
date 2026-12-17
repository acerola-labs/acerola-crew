import { describe, expect, it } from 'vitest';
import type { CharacterFrameRequest, Pose } from '../../../api.type';
import type { HeadView } from '../../hair/hair.data';
import { appearanceFromSeed } from '../../appearance.util';
import { isSeated, POSE_FRAMES } from '../poses.module';
import { buildRig } from './build-rig.module';

const POSES = Object.keys(POSE_FRAMES) as Pose[];
const VIEWS: readonly HeadView[] = ['down', 'up', 'side'];

function request(pose: Pose, frame: number, extra: Partial<CharacterFrameRequest> = {}): CharacterFrameRequest {
  return { appearance: appearanceFromSeed(4242), pose, dir: 'down', frame, ...extra };
}

describe('buildRig', () => {
  it('builds a rig with both arms drawn, for every pose, frame and side', () => {
    for (const pose of POSES) {
      for (let frame = 0; frame < POSE_FRAMES[pose]; frame++) {
        for (const view of VIEWS) {
          const rig = buildRig(request(pose, frame), view);
          const where = `${pose} frame ${frame} ${view}`;
          expect(rig.armLeft.points.length, where).toBeGreaterThan(0);
          expect(rig.armRight.points.length, where).toBeGreaterThan(0);
          expect(rig.view, where).toBe(view);
        }
      }
    }
  });

  it('is deterministic: the same request always gives the same rig', () => {
    for (const pose of POSES) {
      const first = buildRig(request(pose, 1), 'side');
      const second = buildRig(request(pose, 1), 'side');
      expect(second, pose).toEqual(first);
    }
  });

  it('wraps the frame into the loop', () => {
    expect(buildRig(request('walk', 5), 'side')).toEqual(buildRig(request('walk', 1), 'side'));
    expect(buildRig(request('walk', -1), 'side')).toEqual(buildRig(request('walk', 3), 'side'));
  });

  it('seats the character exactly when the pose rules say so', () => {
    for (const pose of POSES) {
      for (const seated of [true, false]) {
        expect(buildRig(request(pose, 0, { seated }), 'down').seated, `${pose} seated=${seated}`).toBe(isSeated(pose, seated));
      }
    }
  });

  it('drops the whole body when seated', () => {
    const standing = buildRig(request('raise_hand', 0, { seated: false }), 'down');
    const seated = buildRig(request('raise_hand', 0, { seated: true }), 'down');
    expect(seated.bodyDy).toBeGreaterThan(standing.bodyDy);
  });
});

describe('held items', () => {
  it('are held in both hands when too big for one', () => {
    for (const held of ['box', 'laptop', 'papers', 'book'] as const) {
      const rig = buildRig(request('stand', 0, { held }), 'down');
      expect(rig.held, held).toBe(held);
      expect(rig.bothHands, held).toBe(true);
    }
  });

  it('are held in one hand when small', () => {
    const rig = buildRig(request('stand', 0, { held: 'coffee' }), 'down');
    expect(rig.held).toBe('coffee');
    expect(rig.bothHands).toBe(false);
  });

  it('drink coffee when drinking with nothing in hand', () => {
    expect(buildRig(request('drink', 0), 'down').held).toBe('coffee');
  });

  it('keep the paddle only where it makes sense', () => {
    expect(buildRig(request('stand', 0, { held: 'paddle' }), 'down').held).toBe('paddle');
    expect(buildRig(request('walk', 0, { held: 'paddle' }), 'down').held).toBe('paddle');
    expect(buildRig(request('read', 0, { held: 'paddle' }), 'down').held).toBe('none');
    expect(buildRig(request('play', 0), 'down').held).toBe('paddle');
  });

  it('show the gesture of rock-paper-scissors, or a fist while counting', () => {
    expect(buildRig(request('rps', 0, { held: 'paper' }), 'down').held).toBe('paper');
    expect(buildRig(request('rps', 0), 'down').held).toBe('rock');
  });
});
