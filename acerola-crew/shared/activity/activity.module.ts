// Translation of the tool calls of Claude Code into readable activities (Portuguese). Pure code, used by the server (real
// transcripts) and by the demo simulator. This file is the front door: each piece lives in its own module.
export type { ActivityDescription, MarkedDescription, ShellOutcome } from './part-description.type';
export { SHELL_DONE_TOOL, SHELL_WAIT_TOOL, SPECIAL } from './special.module';
export { codexApprovalReason, describeWaitingFor } from './wait.module';
export { APP_PLAN_TOOL, APP_WRAP_UP_TOOL } from '../app-tools.data';
export { MAX_QUESTIONS, askRealCount } from '../ask-questions.util';
export { basename } from '../basename.util';
export { formatDuration } from '../duration.util';
export { looksPortuguese } from '../portuguese.util';
export { describeCommand } from '../shell/part-describe.module';
export { describeShellJob } from '../shell/job.module';
export { shellWords, splitShell } from '../shell/words.util';
export { maskSecrets, maskedCut, truncate } from '../text-mask.util';
export { describePrompt, describeTool } from '../tool/part/describe/describe.module';
export { wrapUpReply } from '../wrap-up.module';
