// The order in which the parts of a character are painted, back to front. It changes with the side we see the character from and
// with what they are doing: a hand holding a cup goes over the shirt, an arm resting on the keyboard goes behind the head.
import type { CharacterFrameRequest, Pose } from '../../../api.type';
import { POPCORN } from './item-sprites.data';
import { drawAccessory } from './accessories.component';
import { type Sleeve, drawArm, drawCrossedArms, sleeveOf } from './arms.component';
import { type Costume, drawCostume, drawCostumeBehindBody } from './costumes.component';
import type { DrawContext } from './draw-context.util';
import { drawFacialHair } from './facial-hair.component';
import { drawHairLayer } from './hair-layer.component';
import { drawHead } from './head.component';
import { drawHeldItem } from './held-item.component';
import { itemPosition } from './item-position.util';
import { drawLegs } from './legs.component';
import { drawTorso } from './torso.component';
import { handOf, type ArmPath, type Point } from '../rig/rig.module';

/** What is being painted: the shared context plus the things every layer needs to know. */
interface Scene {
  ctx: DrawContext;
  sleeve: Sleeve;
  /** Top-left corner of the held item, or null. */
  item: Point | null;
  costume: Costume | undefined;
  pose: Pose;
}

/** Poses seen from behind in which the arms reach forward to something past the head (keyboard, machine, cup). */
const ARMS_BEHIND_HEAD_POSES: ReadonlySet<Pose> = new Set<Pose>(['type', 'use', 'drink']);

/** A hand above this row is raised high enough to be drawn over the head instead of the torso. */
const RAISED_HAND_ROW = 16;

const isRaisedHigh = (arm: ArmPath): boolean => handOf(arm)[1] < RAISED_HAND_ROW;

/** Head, facial hair, front hair, accessory and costume: the head with everything on it. */
function drawHeadStack({ ctx, costume }: Scene): void {
  drawHead(ctx);
  drawFacialHair(ctx);
  drawHairLayer(ctx, 'front');
  drawAccessory(ctx);
  drawCostume(ctx, costume);
}

function drawItemIfAny({ ctx, item }: Scene): void {
  if (item) drawHeldItem(ctx, item[0], item[1]);
}

/** Both arms with the plain sleeve, left first. */
function drawBothArms({ ctx, sleeve }: Scene): void {
  drawArm(ctx, ctx.rig.armLeft, sleeve);
  drawArm(ctx, ctx.rig.armRight, sleeve);
}

/** The item sits at a fixed spot (the popcorn bucket in the lap) and the hands travel between it and the mouth. */
function drawWithFixedItem(scene: Scene): void {
  drawLegs(scene.ctx);
  drawTorso(scene.ctx);
  if (scene.ctx.rig.view === 'up') {
    // From behind: the bucket and the arms before the head (the hand that goes to the mouth disappears behind it).
    drawItemIfAny(scene);
    drawBothArms(scene);
    drawHeadStack(scene);
  } else {
    // From the front: the head, the bucket, the arm that hugs it and the hand over it.
    drawHeadStack(scene);
    drawItemIfAny(scene);
    drawBothArms(scene);
  }
}

/** In profile: the far arm first, the near arm last (with a shadow line so it stands out from the torso). */
function drawInProfile(scene: Scene): void {
  const { ctx, sleeve, item } = scene;
  drawArm(ctx, ctx.rig.armLeft, sleeve, { dim: 0.08 });
  drawLegs(ctx);
  drawTorso(ctx);
  drawHeadStack(scene);
  if (item && !ctx.rig.heldBehind) drawHeldItem(ctx, item[0], item[1]);
  drawArm(ctx, ctx.rig.armRight, sleeve, { backShadow: true });
}

/** Arms that hang at the sides or reach forward, painted over the torso before the head. */
function drawLoweredArms({ ctx, sleeve, item }: Scene): void {
  const { rig } = ctx;
  if (!isRaisedHigh(rig.armLeft)) drawArm(ctx, rig.armLeft, sleeve);
  const handsOnItem = item && !rig.heldBehind && rig.bothHands;
  if (!isRaisedHigh(rig.armRight) && !handsOnItem) drawArm(ctx, rig.armRight, sleeve);
}

/** Arms raised above the head (cheering, asking for attention): painted last, over everything. */
function drawRaisedArms({ ctx, sleeve }: Scene): void {
  const { rig } = ctx;
  if (isRaisedHigh(rig.armLeft)) drawArm(ctx, rig.armLeft, sleeve);
  if (isRaisedHigh(rig.armRight)) drawArm(ctx, rig.armRight, sleeve);
}

/** The item held in front of the body, with the hands over its edges when both hold it. */
function drawHeldItemInFront(scene: Scene): void {
  const { ctx, item } = scene;
  if (!item || ctx.rig.heldBehind) return;
  drawHeldItem(ctx, item[0], item[1]);
  if (ctx.rig.bothHands) drawBothArms(scene);
}

/** From the front or from behind. */
function drawFrontOrBack(scene: Scene): void {
  const { ctx, sleeve, pose } = scene;
  const { rig } = ctx;
  const armsBehindHead = rig.view === 'up' && ARMS_BEHIND_HEAD_POSES.has(pose);
  const crossed = rig.crossedArms !== null;
  drawLegs(ctx);
  drawTorso(ctx);
  if (armsBehindHead) drawBothArms(scene);
  if (!crossed && !armsBehindHead) drawLoweredArms(scene);
  drawHeadStack(scene);
  // Crossed arms go over the long hair that falls on the chest (the tapping hand stays visible).
  if (rig.crossedArms) drawCrossedArms(ctx, sleeve, rig.crossedArms.fingersUp);
  drawHeldItemInFront(scene);
  if (!armsBehindHead && !crossed) drawRaisedArms(scene);
}

type SceneLayout = 'fixedItem' | 'profile' | 'frontOrBack';

const SCENE_LAYOUTS: Readonly<Record<SceneLayout, (scene: Scene) => void>> = {
  fixedItem: drawWithFixedItem,
  profile: drawInProfile,
  frontOrBack: drawFrontOrBack,
};

function layoutOf({ rig }: DrawContext): SceneLayout {
  if (rig.view === 'side') return 'profile';
  return rig.heldAt ? 'fixedItem' : 'frontOrBack';
}

/** The fingertips tapping on the arm (crossed arms, seen from behind) and the popcorn kernel on its way to the mouth. */
function drawSmallDetails({ buf, rig, colors }: DrawContext): void {
  if (rig.fingerTapAt) {
    const [x, y] = rig.fingerTapAt;
    buf.set(x + rig.leanX, y + rig.bodyDy, colors.skin.base);
    buf.set(x + rig.leanX, y + 1 + rig.bodyDy, colors.skin.dk);
  }
  if (rig.kernelAt) {
    const [x, y] = rig.kernelAt;
    buf.set(x + rig.leanX, y + rig.bodyDy, POPCORN.palette.p);
    buf.set(x + 1 + rig.leanX, y + rig.bodyDy, POPCORN.palette.y);
  }
}

/** Paints every part of the character into the context's buffer, back to front, except the final outline and shadow. */
export function drawCharacter(ctx: DrawContext, request: CharacterFrameRequest): void {
  const scene: Scene = {
    ctx,
    sleeve: sleeveOf(ctx),
    item: itemPosition(ctx),
    costume: request.costume,
    pose: request.pose,
  };
  // Behind everything: the cape, the long hair (front-facing part) and an item carried on the back.
  drawCostumeBehindBody(ctx, request.costume);
  drawHairLayer(ctx, 'back');
  if (scene.item && ctx.rig.heldBehind) drawHeldItem(ctx, scene.item[0], scene.item[1]);
  SCENE_LAYOUTS[layoutOf(ctx)](scene);
  drawSmallDetails(ctx);
}
