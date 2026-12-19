// Timeline storage that lives only in this process (tests).
import type { TimelineRecord } from '../../../shared/timeline/timeline.module';
import type { TimelineDayInfo, TimelineRow, TimelineStorage } from './storage.type';

/** Storage that lives only in this process (tests). */
export class MemoryTimelineStorage implements TimelineStorage {
  readonly rows: TimelineRow[] = [];

  async append(rows: TimelineRow[]): Promise<void> {
    this.rows.push(...rows);
  }

  async dayBytes(day: string): Promise<number> {
    return this.rows.filter((row) => row.day === day).reduce((total, row) => total + row.bytes, 0);
  }

  async pruneBefore(day: string): Promise<void> {
    for (let i = this.rows.length - 1; i >= 0; i--) if (this.rows[i].day < day) this.rows.splice(i, 1);
  }

  async days(): Promise<TimelineDayInfo[]> {
    const out = new Map<string, TimelineDayInfo>();
    for (const row of this.rows) {
      const info = out.get(row.day);
      if (info) {
        info.bytes += row.bytes;
        info.from = Math.min(info.from, row.at);
        info.to = Math.max(info.to, row.at);
      } else out.set(row.day, { day: row.day, bytes: row.bytes, from: row.at, to: row.at });
    }
    return [...out.values()].sort((first, second) => (first.day < second.day ? 1 : first.day > second.day ? -1 : 0));
  }

  async *lines(day: string): AsyncIterable<string> {
    for (const row of this.rows) if (row.day === day) yield `${JSON.stringify(row.record)}\n`;
  }

  /** The records of a day, for tests. */
  records(day: string): TimelineRecord[] {
    return this.rows.filter((row) => row.day === day).map((row) => row.record);
  }
}
