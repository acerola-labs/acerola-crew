// Order of the rooms in the side list chosen by the user (dragging the room header), stored in the browser by room id (the
// project folder). Rooms that are not in the saved order go to the end, in the order they came.

/** localStorage key holding the saved order. */
const ORDER_KEY = 'crew.rooms.order';
/** Rooms remembered (the most recent ones in the list). */
const MAX_ROOMS = 100;

/** Items in the saved room order; the ones not in it follow, in their original order. */
export function orderRooms<T>(items: readonly T[], idOf: (item: T) => string): T[] {
  const saved = loadOrder();
  if (!saved.length) return items.slice();
  const rank = new Map(saved.map((roomId, position) => [roomId, position]));
  return items
    .map((item, position) => ({ item, position, rank: rank.get(idOf(item)) }))
    .sort((left, right) => (left.rank ?? Infinity) - (right.rank ?? Infinity) || left.position - right.position)
    .map((entry) => entry.item);
}

/** Puts room `fromId` before (or after) `toId` in the list `shown` (ids in the shown order) and saves it. */
export function moveRoom(shown: readonly string[], fromId: string, toId: string, after: boolean): boolean {
  if (fromId === toId || !shown.includes(fromId) || !shown.includes(toId)) return false;
  const rest = shown.filter((id) => id !== fromId);
  rest.splice(rest.indexOf(toId) + (after ? 1 : 0), 0, fromId);
  // saved rooms that are not in the list now (closed or filtered out) keep their relative position at the end
  const old = loadOrder().filter((id) => !rest.includes(id));
  saveOrder([...rest, ...old].slice(0, MAX_ROOMS));
  return true;
}

function loadOrder(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]') as unknown;
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveOrder(ids: string[]): void {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(ids));
  } catch {
    // no storage: the order only lasts until reload
  }
}
