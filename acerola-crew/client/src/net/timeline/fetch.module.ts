// Fetches the timeline the server recorded (GET /api/timeline/days and GET /api/timeline/:day).
import { isDayKey, parseTimeline, type TimelineRecord } from '../../../../shared/timeline/timeline.module';
import { tr } from '../../../../shared/i18n.module';

/** One recorded day the server can replay. */
export interface TimelineDayInfo {
  /** YYYY-MM-DD. */
  day: string;
  bytes: number;
  /** First and last record of the day (epoch ms). */
  from: number;
  to: number;
}

/** The recorded days, and whether the server is recording. */
export interface TimelineDays {
  /** The server is recording (CREW_TIMELINE did not switch it off). */
  recording: boolean;
  days: TimelineDayInfo[];
}

/** Lists the recorded days, dropping malformed entries. Throws on an HTTP failure. */
export async function fetchTimelineDays(signal?: AbortSignal): Promise<TimelineDays> {
  const response = await fetch('/api/timeline/days', { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as Partial<TimelineDays>;
  const days = Array.isArray(body.days)
    ? body.days.filter((info) => isDayKey(info?.day) && Number.isFinite(info.from) && Number.isFinite(info.to))
    : [];
  return { recording: body.recording === true, days };
}

/** The records of one day. Throws on an invalid day or an HTTP failure. */
export async function fetchTimelineDay(day: string, signal?: AbortSignal): Promise<TimelineRecord[]> {
  if (!isDayKey(day)) throw new Error(tr('dia inválido'));
  const response = await fetch(`/api/timeline/${day}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseTimeline(await response.text());
}
