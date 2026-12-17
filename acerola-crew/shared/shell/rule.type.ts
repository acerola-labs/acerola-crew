// The input and output shapes of the rules that describe one shell command in words.
import type { ActivityDescription } from '../activity/part-description.type';

/** One shell command already split into words, with its prefixes peeled off. */
export interface ShellCommand {
  /** Program name (basename of the first word). */
  prog: string;
  /** Words after the program. */
  args: string[];
  /** All the words, program included. */
  words: string[];
  /** The words joined by single spaces. */
  text: string;
  /** How deep the command sits inside `bash -c`, subshells and loops. */
  depth: number;
  /** Describes a nested script (`bash -c '...'`); undefined when it says nothing. */
  describeNested: (script: string, depth: number) => ActivityDescription | undefined;
}

/** A rule's verdict: a description, null to give up on the whole command, undefined to let the next rule try. */
export type RuleVerdict = ActivityDescription | null | undefined;

/** A rule that recognizes one family of commands. */
export type ShellRule = (command: ShellCommand) => RuleVerdict;
