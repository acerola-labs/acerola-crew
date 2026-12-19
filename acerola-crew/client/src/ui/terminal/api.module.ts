// What the terminal window exposes besides the window itself: its constants, types and pure functions.
export {
  OK_RESULT_PREVIEW_LINES,
  PROMPT_PREVIEW_LINES,
  RESULT_PREVIEW_LINES,
  TERMINAL_DOM_LIMIT,
  TERMINAL_UNAVAILABLE_HINT,
} from './terminal.config';
export type {
  DiffLineKind,
  PlainEntry,
  PreviewSplit,
  ResultEntry,
  TerminalBatch,
  TerminalControl,
  TerminalFooter,
  TerminalFooterKind,
  TerminalItem,
  TextPreview,
  ToolEntry,
} from './entry.type';
export { currentTaskText, footerGlyph, spinnerFrames, terminalFooter } from './footer.module';
export { entryKey, TerminalLog, toolKey } from './log.module';
export { parseAppend, parseInit, sanitizeEntries, sessionTerminalUrl, terminalUrl } from './parse.util';
export { diffLineKind, entryTimeTitle, moreLabel, previewText, showToolInput, splitPreview, splitToolTitle } from './preview.util';
export { sessionEndedText, sessionKey, sessionProjectName } from './session.util';
