// Order of each project's agents chosen by the user (dragging the rows of the side list): one order per project, stored in
// the browser by Claude Code session (not by process, which changes when a session is resumed).

/** localStorage key holding the saved orders. */
const ORDER_KEY = 'crew.tabs.order';
/** Projects remembered (the most recent ones). */
const MAX_ROOMS = 50;

/** Saved order: project (room) id to the session ids in the order the user chose. */
type OrderMap = Record<string, string[]>;

/** Saved order first (by session); whoever is not in it goes to the end, in the order it came. */
export function orderAgents<T>(roomId: string, items: readonly T[], sessionOf: (item: T) => string): T[] {
  const saved = loadOrder()[roomId];
  if (!saved?.length) return items.slice();
  const rank = new Map(saved.map((sessionId, position) => [sessionId, position]));
  return items
    .map((item, position) => ({ item, position, rank: rank.get(sessionOf(item)) }))
    .sort((left, right) => (left.rank ?? Infinity) - (right.rank ?? Infinity) || left.position - right.position)
    .map((entry) => entry.item);
}

/** Puts `fromId` before (or after) `toId` in `items` (already in the shown order) and saves the project's order. */
// quality-allow: positional signature kept; the callers (side list, terminal tabs) and the tests live in files owned elsewhere
export function moveAgent<T>(
  roomId: string,
  items: readonly T[],
  idOf: (item: T) => string,
  sessionOf: (item: T) => string,
  fromId: string,
  toId: string,
  after: boolean,
): boolean {
  const moved = items.find((item) => idOf(item) === fromId);
  const rest = items.filter((item) => idOf(item) !== fromId);
  const target = rest.findIndex((item) => idOf(item) === toId);
  if (!moved || target < 0) return false;
  rest.splice(after ? target + 1 : target, 0, moved);
  saveOrder(roomId, rest.map(sessionOf));
  return true;
}

/** Keeps only the lists of session ids: a value in another shape (hand-edited, other version) must not break the side list. */
function sessionListsOf(stored: object): OrderMap {
  const map: OrderMap = {};
  for (const [room, ids] of Object.entries(stored)) {
    if (Array.isArray(ids)) map[room] = ids.filter((id): id is string => typeof id === 'string');
  }
  return map;
}

function loadOrder(): OrderMap {
  try {
    const stored = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '{}') as unknown;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return sessionListsOf(stored);
  } catch {
    return {};
  }
}

function saveOrder(roomId: string, sessions: string[]): void {
  try {
    const map = loadOrder();
    delete map[roomId];
    map[roomId] = sessions;
    const keys = Object.keys(map);
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ROOMS))) delete map[key];
    localStorage.setItem(ORDER_KEY, JSON.stringify(map));
  } catch {
    // no storage: the order only lasts until reload
  }
}
