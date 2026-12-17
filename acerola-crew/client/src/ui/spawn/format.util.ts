// Pure helpers of the "New agent" panel: folder list, short paths, relative time and sizes.
import { tr } from '../../../../shared/i18n.module';
import { isDemoId } from '../../../../shared/timeline/timeline.module';
import type { OfficeSnapshot } from '../../../../shared/types.type';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_BEFORE_DAYS = 48;
const BYTES_PER_KB = 1024;
const ABSOLUTE_PATH = /^(\/|[A-Za-z]:[\\/])/;

/** Room folders, newest first (fallback when the server does not send the list). */
export function spawnFolders(snap: Pick<OfficeSnapshot, 'rooms' | 'agents'> | null | undefined): string[] {
  if (!snap) return [];
  const lastEventByRoom = new Map<string, number>();
  for (const agent of snap.agents)
    lastEventByRoom.set(agent.roomId, Math.max(lastEventByRoom.get(agent.roomId) ?? 0, agent.lastEventAt ?? 0));
  const paths = [...snap.rooms]
    .filter((room) => !isDemoId(room.id) && ABSOLUTE_PATH.test(room.path ?? ''))
    .sort((first, second) => (lastEventByRoom.get(second.id) ?? 0) - (lastEventByRoom.get(first.id) ?? 0))
    .map((room) => room.path);
  return [...new Set(paths)];
}

/** Short path for the list: the home folder becomes "~". */
export function shortPath(path: string): string {
  return path.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/i, '~');
}

/** "agora", "5 min", "3 h", "2 d" (empty without a time). */
export function ago(timestamp: number, now = Date.now()): string {
  if (!timestamp) return '';
  const minutes = Math.max(0, Math.round((now - timestamp) / MS_PER_MINUTE));
  if (minutes < 1) return tr('agora');
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
  const hours = Math.round(minutes / MINUTES_PER_HOUR);
  if (hours < HOURS_BEFORE_DAYS) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

/** Size in bytes as "900 B", "2 KB" or "3,3 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < BYTES_PER_KB) return `${bytes} B`;
  if (bytes < BYTES_PER_KB * BYTES_PER_KB) return `${Math.round(bytes / BYTES_PER_KB)} KB`;
  return `${(bytes / BYTES_PER_KB / BYTES_PER_KB).toFixed(1).replace('.', ',')} MB`;
}
