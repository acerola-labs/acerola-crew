// Small and safe markdown for the agent answers in the terminal. This file is the front door: the tokenizers (blocks,
// inline and tables) are pure and tested in ui/markdown.component.test.ts, and the DOM assembly only uses
// createElement/textContent, so no text from the transcript goes through innerHTML.
//
// Coverage (what Claude Code usually writes): ``` blocks with a language, `code`, **bold**, *italic*, # headings,
// bullet and numbered lists (nested), > quotes, horizontal rules, tables (header, alignment and inline markdown in the
// cells) and links: [text](url), <url> and loose http(s) addresses. http(s) and mailto links open in a new tab; other
// schemes become text with the address in the tip.
export { renderMarkdown } from './markdown-dom.component';
export { tokenizeBlocks } from './markdown-block.module';
export { tokenizeInline } from './markdown-inline.module';
export { splitTableRow } from './markdown-table.util';
export type { MdAlign, MdBlock, MdInline, MdListItem } from './markdown.type';
