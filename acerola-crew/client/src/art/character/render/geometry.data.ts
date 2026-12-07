// Where things sit on the 24x34 character sheet. Standing, the layout from the top is: hair from y~5, head y 7-17, torso 18-23,
// legs 24-28, shoes 29-30. Seated, the torso and head drop by SEAT_DROP pixels. All coordinates in the renderer are in this
// "standing" space; the rig adds the vertical and horizontal offsets of the current pose on top.

/** Size of one character frame in pixels. */
export const CHAR_W = 24;
/** Height of one character frame in pixels. */
export const CHAR_H = 34;

/** Anchor of the sprite: the point between the feet, where it touches the floor. */
export const CHAR_AX = 12;
/** Row of the sprite anchor. */
export const CHAR_AY = 31;

/** Where the head grid starts (its column 0, row 0) when standing: the head and hair templates are drawn from here. */
export const HEAD_X = 5;
/** Row where the head grid starts. */
export const HEAD_Y = 3;

/** How far the body drops when seated. */
export const SEAT_DROP = 4;

/** First row of the torso (and of the shoulders, where the arms start). */
export const TORSO_TOP = 18;

/** First row of the hips: the torso ends just above it and the legs begin. */
export const HIPS_TOP = 24;
