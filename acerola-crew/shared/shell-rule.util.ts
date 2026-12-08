// Small builders for the shell rules: match on the whole command text or on the program name.
import type { ActivityDescription } from './activity-description.type';
import type { RuleVerdict, ShellCommand, ShellRule } from './shell-rule.type';

/** Builds the description once a rule has matched. */
export type Describe = (command: ShellCommand) => ActivityDescription | null | undefined;

/** A rule that fires when the text of the whole command matches `pattern`. */
export function whenText(pattern: RegExp, describe: Describe): ShellRule {
  return (command): RuleVerdict => (pattern.test(command.text) ? describe(command) : undefined);
}

/** A rule that fires when the program name matches `pattern`. */
export function whenProg(pattern: RegExp, describe: Describe): ShellRule {
  return (command): RuleVerdict => (pattern.test(command.prog) ? describe(command) : undefined);
}

/** Runs the rules in order and returns the first verdict that is not undefined. */
export function firstVerdict(rules: readonly ShellRule[], command: ShellCommand): RuleVerdict {
  for (const rule of rules) {
    const verdict = rule(command);
    if (verdict !== undefined) return verdict;
  }
  return undefined;
}
