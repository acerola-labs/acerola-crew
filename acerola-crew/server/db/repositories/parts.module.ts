// The editor parts of a character are stored as JSON next to a version number. When the editor's pieces change shape,
// bump PARTS_VERSION and add the step that upgrades the previous version to `upgrade`; old rows are read through it.
import { parseAppearanceParts, type AppearanceParts } from '../../../shared/appearance/appearance.module';

/** Current version of the stored parts shape; bump it when the editor's pieces change shape. */
export const PARTS_VERSION = 1;

/** One step per version: UPGRADES[n] turns the parts stored as version n into the shape of version n + 1. */
const UPGRADES: Record<number, (parts: unknown) => unknown> = {};

/** The parts of a stored row in today's shape; anything that does not validate becomes "no parts". */
export function readParts(raw: unknown, version: number): AppearanceParts {
  let parts = raw;
  for (let fromVersion = version; fromVersion < PARTS_VERSION; fromVersion++) {
    const step = UPGRADES[fromVersion];
    if (!step) return {};
    parts = step(parts);
  }
  return parseAppearanceParts(parts) ?? {};
}
