// Shapes of the activity descriptions the server and the demo simulator produce from Claude Code tool calls.
import type { ActivityKind, AskQuestion } from '../types.type';

/** What one tool call looks like on screen: the kind, an icon, a short text and an optional longer detail. */
export interface ActivityDescription {
  kind: ActivityKind;
  icon: string;
  text: string;
  detail?: string;
  questions?: AskQuestion[];
  /** Questions that did not fit in `questions` (see Activity.questionsHidden). */
  questionsHidden?: number;
}

/** How a background shell ended. */
export type ShellOutcome = 'ok' | 'failed' | 'killed';

/** An activity with a tool marker (it can go straight into an `Activity` with `...desc`). */
export type MarkedDescription = ActivityDescription & { tool: string; error?: boolean };
