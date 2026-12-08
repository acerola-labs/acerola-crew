// Describes a shell command (the Bash tool) in words: the first line with a real command, its first useful segment and its arguments.
import type { ActivityDescription } from './activity-description.type';
import { basename } from './basename.util';
import { make } from './description-make.util';
import { tr } from './i18n.module';
import { looksPortuguese } from './portuguese.util';
import { isNoise, stripWrappers } from './shell-command.util';
import { DEV_RULES } from './shell-rules-dev.module';
import { FILE_RULES } from './shell-rules-files.module';
import { SYSTEM_RULES } from './shell-rules-system.module';
import type { ShellCommand, ShellRule } from './shell-rule.type';
import { firstVerdict } from './shell-rule.util';
import { shellWords, splitShell } from './shell-words.util';
import { maskedCut } from './text-mask.util';

/** All the rules, in the order they are tried. */
const RULES: readonly ShellRule[] = [...DEV_RULES, ...FILE_RULES, ...SYSTEM_RULES];

/** Deepest nesting (subshells, `bash -c`, loops) that is followed. */
const MAX_DEPTH = 3;
/** Longest command text that goes to the heuristics. */
const MAX_COMMAND_CHARS = 8_000;
const SUBSHELL = /^\(.*\)$/;
const LOOP_KEYWORDS = /^(for|while|until|if|select)$/;
const CLOSING_KEYWORDS = /^(done|fi|else|esac)\b/;

/** What describing one line found: the description and the main program (for the generic text, when there is no description). */
interface LineDescription {
  desc?: ActivityDescription;
  /** Main program found (for the generic text, when there is no description). */
  prog?: string;
}

/** Describes a command already without prefixes. undefined = not recognized. */
function describeWords(words: string[], depth: number): ActivityDescription | undefined {
  if (!words.length) return undefined;
  const command: ShellCommand = {
    prog: basename(words[0]),
    args: words.slice(1),
    words,
    text: words.join(' '),
    depth,
    describeNested: (script, nestedDepth) => describeLine(script, nestedDepth).desc,
  };
  return firstVerdict(RULES, command) ?? undefined;
}

/** Where the main segment of a line is: a ready answer (from a subshell), or the words of the segment and its position. */
interface SegmentSearch {
  answer?: LineDescription;
  main?: string[];
  index: number;
}

/** The first segment that says what the agent is doing, looking inside `( ... )` subshells. */
function findMainSegment(segments: string[], depth: number): SegmentSearch {
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (SUBSHELL.test(segment) && depth < MAX_DEPTH) {
      const inner = describeLine(segment.slice(1, -1), depth + 1);
      if (inner.desc || inner.prog) return { answer: inner, index };
      continue;
    }
    const words = stripWrappers(shellWords(segment.replace(/^\{\s*/, '')));
    if (!isNoise(words)) return { main: words, index };
  }
  return { index: -1 };
}

const isCode = (line: string): boolean => !!line.trim() && !line.trim().startsWith('#');

/** Loops and conditionals: what matters is the body (`do ...` / `then ...`), on the same line or the next ones. */
function describeLoopBody(segments: string[], mainIndex: number, laterLines: string[], depth: number): LineDescription {
  const rest = segments.slice(mainIndex + 1).join('; ');
  const body = /^(?:do|then)\b\s*(.*)$/s.exec(rest.replace(/^.*?;\s*(?=(do|then)\b)/s, ''))?.[1]?.trim();
  const next = [body, ...laterLines]
    .filter((candidate) => candidate && candidate.trim() && !CLOSING_KEYWORDS.test(candidate.trim()))
    .join('\n');
  const inner = next ? describeLine(next, depth + 1) : {};
  return inner.desc ? inner : { desc: make('run', '🔁', tr('Repetindo um comando em lote')) };
}

/** Describes the first "real" line of a piece of shell. */
function describeLine(text: string, depth: number): LineDescription {
  const lines = text.replace(/\\\r?\n/g, ' ').split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex].trim();
    if (!isCode(line)) continue;
    const segments = splitShell(line);
    const found = findMainSegment(segments, depth);
    if (found.answer) return found.answer;
    const laterLines = lines.slice(lineIndex + 1);
    if (!found.main) {
      // Only setup on this line (e.g. `S=/tmp/x`, `cd folder`): go on to the next one, unless it is the last; then describe
      // whatever there is (e.g. a lone `sleep 5`).
      if (laterLines.some(isCode)) continue;
      const words = stripWrappers(shellWords(segments[0] ?? ''));
      return { desc: describeWords(words, depth), prog: words[0] };
    }
    if (LOOP_KEYWORDS.test(found.main[0]) && depth < MAX_DEPTH) return describeLoopBody(segments, found.index, laterLines, depth);
    return { desc: describeWords(found.main, depth), prog: found.main[0] };
  }
  return {};
}

/** The generic text for a command nothing recognized: "Rodando <program>" when the name is plain. */
function genericText(prog: string): string {
  return /^[A-Za-z][\w.+-]{0,23}$/.test(prog) ? tr('Rodando {0}', [prog]) : tr('Rodando um comando no terminal');
}

/**
 * Describes a shell command (the Bash tool) in Portuguese. The heuristic looks at the first line with a real command (it
 * skips `X=1`, `cd`, `set -e`, comments), the first useful segment (before `|`, `&&`, `;`) and the arguments. The Bash
 * `description` only becomes the text when it is in Portuguese (the model usually writes it in English); otherwise it goes
 * to the detail.
 */
export function describeCommand(command: string, description?: string): ActivityDescription {
  const detail = command.trim();
  let found: LineDescription = {};
  try {
    found = describeLine(maskedCut(detail).slice(0, MAX_COMMAND_CHARS), 0);
  } catch {
    found = {}; // a command too strange for the heuristic: falls back to the generic text
  }
  if (found.desc) return make(found.desc.kind, found.desc.icon, found.desc.text, detail);
  const said = description?.trim();
  if (said && looksPortuguese(said)) return make('run', '💻', said, detail);
  return make('run', '💻', genericText(basename(found.prog ?? '')), said ? `${said} — ${detail}` : detail);
}
