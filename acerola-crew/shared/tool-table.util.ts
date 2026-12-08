// Builds the tables that map a tool name to the function that describes it.
import type { ToolDescriber } from './tool-call.type';

/** One describer for several tool names, as table entries. */
export function describeAs(names: readonly string[], describer: ToolDescriber): Record<string, ToolDescriber> {
  return Object.fromEntries(names.map((name) => [name, describer]));
}
