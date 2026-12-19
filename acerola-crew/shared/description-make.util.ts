// Builds an activity description with its text and detail masked and cut to the visible size.
import type { ActivityDescription } from './activity/part-description.type';
import { maskedCut } from './text-mask.util';
import type { ActivityKind } from './types.type';

/** Longest visible text of an activity (characters). */
export const MAX_TEXT = 46;
/** Longest detail of an activity (characters). */
export const MAX_DETAIL = 300;

/**
 * An activity description: the text is masked before it is cut (a secret cut in half would leak its beginning; the earlier
 * cut only avoids running the expressions over huge heredocs).
 */
export function make(kind: ActivityKind, icon: string, text: string, detail?: string): ActivityDescription {
  return {
    kind,
    icon,
    text: maskedCut(text, MAX_TEXT),
    ...(detail ? { detail: maskedCut(detail, MAX_DETAIL) } : {}),
  };
}
