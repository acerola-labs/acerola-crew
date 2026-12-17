// Text of a delivery: the headline and the summary taken from the agent's reply, and the files that the reply cites.
import { isAbsolute, join, normalize } from 'node:path';
import { pathProblem } from '../files.component';

const HEADLINE_MAX = 180;
const SUMMARY_MAX = 600;
/** File paths to view that are cited in the reply: in markdown links or loose. */
const LINK_RE = /\]\(\s*<?([^)\s>]+?\.(?:png|jpe?g|gif|webp|svg|pdf|mp4|mov|webm|html?))(?::\d+)?>?\s*\)/gi;
const BARE_RE =
  /(?:^|[\s(`"'])((?:\/|[A-Za-z]:[\\/])[^\s`"'()<>]+?\.(?:png|jpe?g|gif|webp|svg|pdf|mp4|mov|webm|html?))(?=$|[\s`"'),.;:!?])/gim;

/** The text without markdown (code blocks, links, emphasis, headings and list marks), in one line. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/`{3}[\s\S]*?`{3}/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$|[.,;:!?])/g, '$1$2')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The text cut to `max` characters at a word boundary when there is a good one, with an ellipsis. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const lastSpace = head.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? head.slice(0, lastSpace) : head).replace(/[\s,;:.-]+$/, '')}…`;
}

/** The non-empty paragraphs of the text, with the code blocks taken out. */
function paragraphs(text: string): string[] {
  return text
    .replace(/`{3}[\s\S]*?`{3}/g, '\n\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

const isProse = (paragraph: string) => !/^(\||#|>|[-*+]\s|\d+[.)]\s|`{3})/.test(paragraph) && !/^[A-Z_ ]+:\s/.test(paragraph);

/** First sentence of the reply (the headline), without markdown. */
export function headlineOf(text: string): string {
  const first = paragraphs(text).find(isProse) ?? paragraphs(text)[0] ?? '';
  const plain = stripMarkdown(first);
  const match = /^(.+?[.!?])(\s|$)/.exec(plain);
  return cut(match ? match[1] : plain, HEADLINE_MAX);
}

/** Last running-text paragraph (the plain-language summary), if it is different from the headline. */
export function summaryOf(text: string, headline: string): string | undefined {
  const paras = paragraphs(text).filter(isProse);
  const last = paras[paras.length - 1];
  if (!last || paras.length < 2) return undefined;
  const plain = stripMarkdown(last);
  if (plain.length < 60 || plain.startsWith(headline.replace(/…$/, ''))) return undefined;
  return cut(plain, SUMMARY_MAX);
}

/** The path as cited in the reply, decoded and without the `file://` scheme. */
function citedPath(raw: string): string {
  let filePath = raw.trim();
  try {
    filePath = decodeURIComponent(filePath);
  } catch {
    // keeps it as it came
  }
  if (filePath.startsWith('file://')) filePath = filePath.slice(7).replace(/^\/([A-Za-z]:)/, '$1');
  return filePath;
}

/** The absolute path of a cited file, or undefined when it is a URL or it is relative and there is no project folder. */
function absoluteCitedPath(raw: string, project?: string): string | undefined {
  const filePath = citedPath(raw);
  // URL scheme (http:, mailto:...); a single letter is a Windows drive (C:\...), not a scheme.
  if (/^[a-z][a-z0-9+.-]+:/i.test(filePath)) return undefined;
  if (isAbsolute(filePath)) return normalize(filePath);
  return project ? normalize(join(project, filePath)) : undefined;
}

/** File paths to view that are cited in the reply (absolute, or relative to the project folder). */
export function linkedFiles(text: string, project?: string): string[] {
  const out = new Set<string>();
  const add = (raw: string) => {
    const filePath = absoluteCitedPath(raw, project);
    if (filePath && !pathProblem(filePath)) out.add(filePath);
  };
  for (const match of text.matchAll(LINK_RE)) add(match[1]);
  for (const match of text.matchAll(BARE_RE)) add(match[1]);
  return [...out];
}
