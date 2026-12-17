// Masking and cutting of the rollout's free text. The only path of the rollout's text to the screen is maskedCut: it masks
// the secrets BEFORE any cut. Also here: the Codex encrypted text (it never goes to the screen) and the masking of the tool
// inputs that fall into describeTool.
import { maskedCut } from '../../../../shared/activity/activity.module';
import { rec, str, type Rec } from './util.util';

/** The masking-and-cut function, shared with the Claude side (defined in shared/activity.ts: masking before any cut, with a fixed ceiling). */
export { maskedCut };

/** Visible size of an activity's text (the same cut as shared/activity.ts), for a text built here. */
export const ACTIVITY_TEXT_MAX = 46;

/**
 * Inputs of the shared descriptions (`describeTool`, `SPECIAL`): the model's free text reaches them already masked by
 * maskedCut (shared/activity.ts also masks before cutting; here is the guarantee on the Codex side). Only free text: paths
 * and URLs pass as they came.
 */
export function maskedText(value: unknown): string | undefined {
  return typeof value === 'string' ? maskedCut(value) : undefined;
}

const maskedValue = (value: unknown): unknown => (typeof value === 'string' ? maskedCut(value) : value);

/** Text encrypted by Codex (0.160.1: the multi-agent message comes as a Fernet token, `gAAAAA` + url-safe base64). */
const ENCRYPTED = /^gAAAAA[A-Za-z0-9_-]{20,}={0,2}$/;

/** The text is encrypted (unreadable): it never goes to the screen, not even as a title, activity or terminal input. */
export function isEncryptedText(text: string): boolean {
  return ENCRYPTED.test(text.trim());
}

/** The text, if it is readable: neither empty nor encrypted. */
export function plainText(value: unknown): string | undefined {
  const text = str(value);
  return text && !isEncryptedText(text) ? text : undefined;
}

/** `questions` of an AskUserQuestion with the question, header and options (label and description) masked; the positions stay. */
export function maskedQuestions(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item) => {
    const question = rec(item);
    if (!question) return item;
    const options = Array.isArray(question.options)
      ? question.options.map((rawOption) => {
          const option = rec(rawOption);
          return option ? { ...option, label: maskedValue(option.label), description: maskedValue(option.description) } : rawOption;
        })
      : question.options;
    return { ...question, question: maskedValue(question.question), header: maskedValue(question.header), options };
  });
}

/** Keys whose value is a path or a URL (not free text). */
const PATH_KEYS = new Set(['file_path', 'notebook_path', 'path', 'url']);

/** Input of a tool that falls into `describeTool` by name: each free text (first level) and the questions, masked. */
export function maskedInput(input: Rec): Rec {
  const out: Rec = {};
  for (const [key, value] of Object.entries(input))
    out[key] = key === 'questions' ? maskedQuestions(value) : PATH_KEYS.has(key) ? value : maskedValue(value);
  return out;
}
