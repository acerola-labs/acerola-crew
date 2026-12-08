// The building core (columns 0 and 1): reception with elevators, restrooms, cafe and lounge. Compact (column 0): reception and
// a lounge with a kitchenette. Each room lives in its own module; this file is the front door that re-exports them all.
export { CAFE_ID, CORE_WALLS, ELEVATOR_CX, LOUNGE_ID, RECEPTION_ID, RESTROOM_ID } from './core.data';
export { layoutBreakRoom } from './core-breakroom.module';
export { layoutCafe } from './core-cafe.module';
export { layoutLounge } from './core-lounge.module';
export { layoutReception } from './core-reception.module';
export { layoutRestroom } from './core-restroom.module';
