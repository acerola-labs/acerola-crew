// Notification methods the client opts out of when it initializes the app-server connection.
/** Notifications Crew does not use (text deltas, command output, audio): the app-server does not even send them. */
export const OPT_OUT_NOTIFICATIONS: readonly string[] = [
  'item/agentMessage/delta',
  'item/plan/delta',
  'item/reasoning/summaryTextDelta',
  'item/reasoning/summaryPartAdded',
  'item/reasoning/textDelta',
  'item/commandExecution/outputDelta',
  'item/commandExecution/terminalInteraction',
  'item/fileChange/outputDelta',
  'item/mcpToolCall/progress',
  'command/exec/outputDelta',
  'process/outputDelta',
  'turn/diff/updated',
  'thread/realtime/outputAudio/delta',
  'thread/realtime/transcript/delta',
  'thread/realtime/item/transcript/delta',
];
