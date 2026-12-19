/**
 * Character poses. In parentheses: expected number of frames.
 * "Seated" poses (sit/type/sleep) assume the character is on a seat: the legs
 * are hidden/folded and the body sits ~4px lower than when standing.
 */
export type Pose =
  | 'stand' // standing still, subtle breathing (2)
  | 'walk' // walking (4)
  | 'run' // running, wider steps and leaning body (4)
  | 'sit' // sitting still (2)
  | 'type' // sitting and typing, usually dir 'up', back to the camera, arms alternating (4)
  | 'sleep' // sitting and dozing: head down (2)
  | 'drink' // standing, bringing the cup to the mouth (2), use with held 'coffee' or 'water'
  | 'use' // standing and operating a machine: arm stretched forward (2)
  | 'raise_hand' // arm raised and waving, asking for attention (2); works standing and seated (opts.seated)
  | 'talk' // standing and chatting, gesturing (2)
  | 'stretch' // standing and stretching, arms up (2)
  | 'read' // standing or seated holding a book/papers in front (2)
  | 'play' // ping-pong: paddle in hand, alternating arm (2)
  | 'wait' // sitting and waiting for something to finish (e.g. a shell), leaning back (2). With held 'popcorn': bucket hand to the mouth, eating popcorn; with no item: arms crossed, fingers/foot tapping
  // --- social life (additive)
  | 'cheer' // celebrating: both arms up, fists clenched, mouth open, little jump on frame 1 (2). Standing or seated (opts.seated)
  | 'laugh' // laughing out loud: eyes closed in an arc, mouth open, one hand on the belly, body shaking 1px (2). Standing or seated
  | 'game' // playing a video game: controller (held 'controller') in both hands in front of the chest, thumbs moving, body leaning toward the screen (2). Standing or seated
  | 'rps' // rock-paper-scissors. held 'none': closed fist going up (frame 0) and down (1) on the "jo-ken-po" count; held 'rock'|'paper'|'scissors': arm stretched forward showing the gesture (2). Standing (seated also works)
  | 'groom' // in front of the mirror (usually dir 'up', back to the camera): one hand near the face/hair going back and forth, lipstick, comb, fixing the hair (2). Optional held 'lipstick'|'comb'. Standing
  | 'sulk'; // upset (lost the bet/match): drooping shoulders, head down, half-closed eyes, arms hanging (2). Standing or seated

/** Item a character may hold while posing. */
export type HeldItem =
  | 'none'
  | 'coffee'
  | 'water'
  | 'papers'
  | 'laptop'
  | 'book'
  | 'box'
  | 'paddle'
  | 'popcorn'
  // --- social life (additive)
  | 'controller' // video game controller (pose 'game'; standing/walking, in one hand)
  | 'rock' // pose 'rps': closed hand (rock)
  | 'paper' // pose 'rps': open hand, palm down (paper)
  | 'scissors' // pose 'rps': index and middle fingers in a V (scissors)
  | 'phone' // cell phone (with 'read' or 'sit': looking at the screen, thumb scrolling; bluish lit screen)
  | 'lipstick' // lipstick (pose 'groom')
  | 'comb'; // comb (pose 'groom')
