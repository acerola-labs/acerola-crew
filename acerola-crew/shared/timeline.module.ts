// Timeline of the office (timelapse): the format of the records the server writes (server/history/timeline.ts) and the
// rebuilding of the state, used by the client player. Pure code: no Node or DOM APIs. This file is the front door: each piece
// lives in its own module (the records themselves are described in timeline.type.ts).
export { compactAccount, compactActivity, compactAgent, compactRoom, compactShell } from './timeline-compact.module';
export { dayKey, dayStart, isDayKey, shiftDay } from './timeline-day.util';
export { applyChanges, diffFrames } from './timeline-diff.module';
export { TIMELINE_VERSION, compactSnapshot, emptyFrame, frameOf, isDemoId, keyframeOf } from './timeline-frame.module';
export { parseTimeline } from './timeline-parse.module';
export { activityId, toAccountInfo, toActivity, toAgentInfo, toRoomInfo } from './timeline-restore.module';
export type {
  TimelineAccount,
  TimelineActivity,
  TimelineAgent,
  TimelineChanges,
  TimelineDelta,
  TimelineEnd,
  TimelineFrame,
  TimelineKeyframe,
  TimelinePatch,
  TimelineRecord,
  TimelineRoom,
  TimelineShell,
} from './timeline.type';
