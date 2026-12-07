/** Every furniture piece the art module can draw. Comments give the footprint in tiles and how each piece is used. */
export type FurnitureKind =
  // --- office (project rooms)
  | 'desk' // 2x1. Desk with the monitor facing SOUTH (screen visible to the camera), keyboard and mug. rects.screen = screen area.
  | 'desk_back' // 2x1. Desk seen from the other side: we see the BACK of the monitor; the person sits NORTH of it, facing down (face visible). For face-to-face desk islands. Same variants as desk.
  | 'office_chair_front' // 1x1 seat facing DOWN (backrest to the north, drawn BEFORE the character; no front). Pair of desk_back.
  | 'office_chair' // 1x1 seat. Backrest to the south (character sits facing up, back to the camera). front = backrest.
  | 'bookshelf' // 2x1 against the north wall. Colorful books.
  | 'filing_cabinet' // 1x1 drawer cabinet.
  | 'printer' // 1x1 printer on a low cabinet.
  | 'trash_bin' // 1x1 small trash bin (may be much smaller than the tile).
  | 'plant_small' // 1x1 small pot. variants: 'fern' | 'succulent' | 'flower'
  | 'plant_tall' // 1x1 tall plant (up to ~2 tiles high). variants: 'palm' | 'ficus' | 'monstera' | 'bonsai'
  | 'glass_partition' // 1x1 glass partition segment on a white base (half wall + bluish glass with reflection). variants: 'h' (runs east-west) | 'v' (runs north-south) | 'end' (tip/column)
  | 'binder_shelf' // 1x1 tall, narrow shelf with colorful binders (blue/orange/green) and boxes.
  | 'meeting_table' // 3x2 meeting table/counter for subagents.
  | 'stool' // 1x1 simple seat (stool). The character may sit facing any direction.
  | 'floor_lamp' // 1x1 floor lamp. rects.glow = center of the light.
  | 'water_cooler' // 1x1 water cooler with a blue jug. Use: the character stands SOUTH of it, facing up.
  // --- mounted on the north wall (mount: 'wall')
  | 'whiteboard' // 3 tiles wide. Kanban board. rects.board = area where the render draws the post-its.
  | 'window' // 2 tiles. Window; rects.glass = glass (the render draws the sky before the frame).
  | 'clock' // 1 tile. Clock; rects.face = dial (hands drawn by the render).
  | 'poster' // 1 tile. variants: 'code' | 'coffee' | 'rocket' | 'cat' | 'bug' | 'ship_it'
  | 'painting' // 2 tiles. Framed painting; rects.art = painting area (may receive an AI-generated image).
  | 'tv' // 2 tiles. Wall TV; rects.tv = screen.
  | 'light_switch' // 1 tile (the sprite is small). variants: 'on' | 'off'
  | 'elevator' // 2 tiles. Elevator door; state 0..4 = door closed .. fully open. Includes the light/arrow above.
  | 'door_frame' // 2 tiles. Door frame drawn over the opening in the north wall face.
  | 'sign' // 3 tiles. Sign with the room name; rects.sign = text area (the render writes the name).
  | 'mirror' // 1 tile. Mirror (above the restroom sinks). (Additive) rects.glass = reflective area (the world may draw the reflection of whoever stands in front).
  | 'shelf_wall' // 2 tiles. Wall shelf with objects.
  // --- kitchenette / coffee
  | 'counter' // 1x1 counter segment (against the north wall). variants: 'plain' | 'drawers'
  | 'counter_sink' // 1x1 counter with a sink.
  | 'coffee_machine' // 1x1 counter with a coffee machine on top. Use: character to the SOUTH, facing up. state 0 = idle, 1 = brewing.
  | 'microwave' // 1x1 counter with a microwave.
  | 'fridge' // 1x1 tall fridge.
  | 'vending_machine' // 1x1 tall, lit snack machine.
  | 'cafe_table' // 1x1 small round table.
  | 'cafe_chair' // 1x1 seat. variant = direction the sitter faces: 'up' | 'down' | 'left' | 'right'. front when 'up'.
  // --- lounge
  | 'sofa' // 3x1 seat. variant 'down' (facing the camera) | 'up' (back to the camera, front = backrest).
  | 'armchair' // 1x1 seat. Variants like cafe_chair.
  | 'coffee_table' // 2x1 center table.
  | 'pingpong_table' // 3x2 ping-pong table (vertical net in the middle; players at the west/east ends).
  | 'beanbag' // 1x1 beanbag (seat). Color variants: 'red' | 'blue' | 'yellow' | 'green'
  | 'arcade' // 1x1 arcade cabinet (used as a machine: character to the south, facing up). (Additive) rects.screen = screen (the world may draw drawScreen 'game' on top during a match).
  // --- restroom
  | 'toilet_stall' // 2x2 stall with a toilet. The character enters through the door (SOUTH side) and disappears. front = partition/door. state 0 = free (door ajar), 1 = occupied (door closed, red indicator).
  | 'sink' // 1x1 sink with a cabinet (against the north wall; use 'mirror' on the wall above).
  // --- reception
  | 'reception_desk' // 3x1 reception counter.
  | 'bench'; // 2x1 waiting bench (seat, facing down).

/** Static description of a furniture kind: where it mounts, how many tiles it covers and which variants and states it has. */
export interface FurnitureDef {
  /** Whether the piece stands on the floor or hangs on the north wall. */
  mount: 'floor' | 'wall';
  /**
   * Floor: tiles occupied on the ground (w x h).
   * Wall: width in tiles on the wall face (h ignored).
   */
  footprint: { w: number; h: number };
  /** Floor: whether the tiles block passage. Seats do not block (the character "enters" them). */
  blocks: boolean;
  /** It is a seat (a character may sit on it). */
  seat?: boolean;
  /** Names of the visual variants (colors, orientations), when the kind has any. */
  variants?: readonly string[];
  /** Number of visual states (e.g. elevator 5, toilet_stall 2). */
  states?: number;
}

/**
 * Furniture catalog. Anchor (ax, ay) of the furniture sprites:
 * - mount 'floor': (ax, ay) is the BOTTOM CENTER point of the footprint in the world,
 *   that is, (x0 + w*TILE/2, y0 + h*TILE) where (x0, y0) is the top-left corner of the footprint.
 *   The sprite may extend upward (height) and slightly to the sides.
 * - mount 'wall': (ax, ay) is the BOTTOM CENTER point of the wall stretch, that is,
 *   on the baseboard line (base of the wall face). The sprite "floats" at the right height by itself.
 * Depth ordering: by the world y of the anchor (greater y = drawn later).
 */
export const FURNITURE: Readonly<Record<FurnitureKind, FurnitureDef>> = {
  desk: { mount: 'floor', footprint: { w: 2, h: 1 }, blocks: true, variants: ['wood', 'white', 'dark'] },
  desk_back: { mount: 'floor', footprint: { w: 2, h: 1 }, blocks: true, variants: ['wood', 'white', 'dark'] },
  office_chair_front: {
    mount: 'floor',
    footprint: { w: 1, h: 1 },
    blocks: false,
    seat: true,
    variants: ['black', 'blue', 'red', 'green', 'gray'],
  },
  office_chair: {
    mount: 'floor',
    footprint: { w: 1, h: 1 },
    blocks: false,
    seat: true,
    variants: ['black', 'blue', 'red', 'green', 'gray'],
  },
  bookshelf: { mount: 'floor', footprint: { w: 2, h: 1 }, blocks: true },
  filing_cabinet: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  printer: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  trash_bin: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  plant_small: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true, variants: ['fern', 'succulent', 'flower'] },
  plant_tall: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true, variants: ['palm', 'ficus', 'monstera', 'bonsai'] },
  glass_partition: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true, variants: ['h', 'v', 'end'] },
  binder_shelf: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  meeting_table: { mount: 'floor', footprint: { w: 3, h: 2 }, blocks: true },
  stool: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: false, seat: true },
  floor_lamp: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  water_cooler: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  whiteboard: { mount: 'wall', footprint: { w: 3, h: 0 }, blocks: false },
  window: { mount: 'wall', footprint: { w: 2, h: 0 }, blocks: false },
  clock: { mount: 'wall', footprint: { w: 1, h: 0 }, blocks: false },
  poster: { mount: 'wall', footprint: { w: 1, h: 0 }, blocks: false, variants: ['code', 'coffee', 'rocket', 'cat', 'bug', 'ship_it'] },
  painting: { mount: 'wall', footprint: { w: 2, h: 0 }, blocks: false },
  tv: { mount: 'wall', footprint: { w: 2, h: 0 }, blocks: false },
  light_switch: { mount: 'wall', footprint: { w: 1, h: 0 }, blocks: false, variants: ['on', 'off'] },
  elevator: { mount: 'wall', footprint: { w: 2, h: 0 }, blocks: false, states: 5 },
  door_frame: { mount: 'wall', footprint: { w: 2, h: 0 }, blocks: false },
  sign: { mount: 'wall', footprint: { w: 3, h: 0 }, blocks: false },
  mirror: { mount: 'wall', footprint: { w: 1, h: 0 }, blocks: false },
  shelf_wall: { mount: 'wall', footprint: { w: 2, h: 0 }, blocks: false },
  counter: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true, variants: ['plain', 'drawers'] },
  counter_sink: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  coffee_machine: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true, states: 2 },
  microwave: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  fridge: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  vending_machine: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  cafe_table: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  cafe_chair: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: false, seat: true, variants: ['up', 'down', 'left', 'right'] },
  sofa: { mount: 'floor', footprint: { w: 3, h: 1 }, blocks: false, seat: true, variants: ['down', 'up'] },
  armchair: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: false, seat: true, variants: ['up', 'down', 'left', 'right'] },
  coffee_table: { mount: 'floor', footprint: { w: 2, h: 1 }, blocks: true },
  pingpong_table: { mount: 'floor', footprint: { w: 3, h: 2 }, blocks: true },
  beanbag: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: false, seat: true, variants: ['red', 'blue', 'yellow', 'green'] },
  arcade: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  toilet_stall: { mount: 'floor', footprint: { w: 2, h: 2 }, blocks: true, states: 2 },
  sink: { mount: 'floor', footprint: { w: 1, h: 1 }, blocks: true },
  reception_desk: { mount: 'floor', footprint: { w: 3, h: 1 }, blocks: true },
  bench: { mount: 'floor', footprint: { w: 2, h: 1 }, blocks: false, seat: true },
};
