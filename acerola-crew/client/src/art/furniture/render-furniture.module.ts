// Furniture dispatch by kind (pure). Each combination (kind, variant, state, variation) is generated once
// and cached by the caller (see art/art.module.ts).
import { FURNITURE, type FurnitureKind } from '../api.type';
import { trim, type BufFurniture } from '../core/sprite.util';
import * as common from './common/common.util';
import * as office from './office/office.util';
import * as wall from './wall/wall.util';

/** How many detail variations (seed) each kind has; the others ignore the seed. */
export const SEED_VARIATIONS: Partial<Record<FurnitureKind, number>> = {
  desk: 6,
  desk_back: 4,
  bookshelf: 4,
  binder_shelf: 4,
  meeting_table: 2,
  shelf_wall: 3,
  painting: 2,
  coffee_table: 2,
  plant_small: 3,
  plant_tall: 3,
};

/** Normalised furniture options: a valid variant, a state in range and the detail seed. */
export interface NormalizedFurniture {
  variant: string | undefined;
  state: number;
  vseed: number;
}

/** Normalises variant/state/seed to valid values of the catalogue. */
export function normalizeFurniture(kind: FurnitureKind, variant?: string, state?: number, seed?: number): NormalizedFurniture {
  const def = FURNITURE[kind];
  const normalizedVariant = def.variants ? (variant && def.variants.includes(variant) ? variant : def.variants[0]) : undefined;
  const states = def.states ?? 1;
  const normalizedState = Math.max(0, Math.min(states - 1, Math.floor(state ?? 0)));
  const variations = SEED_VARIATIONS[kind] ?? 1;
  const vseed = variations > 1 ? ((Math.floor(seed ?? 0) % variations) + variations) % variations : 0;
  return { variant: normalizedVariant, state: normalizedState, vseed };
}

/** Builds the sprites of one furniture kind from its normalised options. */
type FurnitureBuilder = (options: NormalizedFurniture) => BufFurniture;

const BUILDERS: Readonly<Record<FurnitureKind, FurnitureBuilder>> = {
  desk: (options) => office.desk(options.variant, options.vseed),
  desk_back: (options) => office.deskBack(options.variant, options.vseed),
  office_chair: (options) => office.officeChair(options.variant),
  office_chair_front: (options) => office.officeChairFront(options.variant),
  bookshelf: (options) => office.bookshelf(options.vseed),
  filing_cabinet: () => office.filingCabinet(),
  printer: () => office.printer(),
  trash_bin: () => office.trashBin(),
  plant_small: (options) => office.plantSmall(options.variant, options.vseed),
  plant_tall: (options) => office.plantTall(options.variant, options.vseed),
  glass_partition: (options) => office.glassPartition(options.variant),
  binder_shelf: (options) => office.binderShelf(options.vseed),
  meeting_table: (options) => office.meetingTable(options.vseed),
  stool: () => office.stool(),
  floor_lamp: () => office.floorLamp(),
  water_cooler: () => office.waterCooler(),
  whiteboard: () => wall.whiteboard(),
  window: () => wall.windowItem(),
  clock: () => wall.clock(),
  poster: (options) => wall.poster(options.variant),
  painting: (options) => wall.painting(options.vseed),
  tv: () => wall.television(),
  light_switch: (options) => wall.lightSwitch(options.variant),
  elevator: (options) => wall.elevator(options.state),
  door_frame: () => wall.doorFrame(),
  sign: () => wall.sign(),
  mirror: () => wall.mirror(),
  shelf_wall: (options) => wall.shelfWall(options.vseed),
  counter: (options) => common.counter(options.variant),
  counter_sink: () => common.counterSink(),
  coffee_machine: (options) => common.coffeeMachine(options.state),
  microwave: () => common.microwave(),
  fridge: () => common.fridge(),
  vending_machine: () => common.vendingMachine(),
  cafe_table: () => common.cafeTable(),
  cafe_chair: (options) => common.cafeChair(options.variant),
  sofa: (options) => common.sofa(options.variant),
  armchair: (options) => common.armchair(options.variant),
  coffee_table: (options) => common.coffeeTable(options.vseed),
  pingpong_table: () => common.pingpongTable(),
  beanbag: (options) => common.beanbag(options.variant),
  arcade: () => common.arcade(),
  toilet_stall: (options) => common.toiletStall(options.state),
  sink: () => common.sink(),
  reception_desk: (options) => common.receptionDesk(options.vseed),
  bench: () => common.bench(),
};

/** Generates the sprites (in buffers) of a piece of furniture, trimmed to their content. */
export function renderFurniture(kind: FurnitureKind, variant?: string, state?: number, seed?: number): BufFurniture {
  const furniture = BUILDERS[kind](normalizeFurniture(kind, variant, state, seed));
  return { base: trim(furniture.base), front: furniture.front ? trim(furniture.front) : undefined };
}
