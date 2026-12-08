// The input and output shapes of the rules that explain one command segment to a lay person.
import type { CmdView, ExplainContext, Seg } from './explain-types.type';

/** Everything a rule needs to know about one command segment. */
export interface SegmentEnv {
  seg: Seg;
  /** Program (basename of the first word). */
  prog: string;
  /** All the words of the segment, program included. */
  words: string[];
  /** The positional arguments (no flags). */
  args: string[];
  /** The words joined by single spaces. */
  text: string;
  ctx: ExplainContext;
  /** The whole command line (for SQL checks that look beyond the words). */
  whole: string;
}

/** A rule that recognizes one family of commands; undefined lets the next rule try. */
export type ExplainRule = (env: SegmentEnv) => CmdView | undefined;
