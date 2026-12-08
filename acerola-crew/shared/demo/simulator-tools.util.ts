// The tools the simulated agents use at random while working: which one is drawn by the roll, and with which fake arguments.
import { describeTool, SPECIAL, type ActivityDescription } from '../activity.module';
import { ROOT } from './simulator-config.data';
import { pickWith } from './simulator-core.util';
import type { SimAgent } from './simulator.type';

/** What a tool description is built from. */
interface ToolDraw {
  agent: SimAgent;
  /** The absolute path of the file drawn for this action. */
  path: string;
}

/** Upper bound (exclusive) of the roll for each tool, in the order they are checked; the roll above all of them is TodoWrite. */
const TOOL_ROLLS: ReadonlyArray<{ below: number; describe: (draw: ToolDraw) => ActivityDescription }> = [
  { below: 0.26, describe: ({ path }) => describeTool('Read', { file_path: path }) },
  { below: 0.44, describe: ({ path }) => describeTool('Edit', { file_path: path }) },
  { below: 0.5, describe: ({ path }) => describeTool('Write', { file_path: path }) },
  { below: 0.62, describe: ({ agent }) => describeTool('Grep', { pattern: pickWith(agent.project.greps, agent.rng) }) },
  { below: 0.66, describe: () => describeTool('Glob', { pattern: '**/*.ts' }) },
  { below: 0.82, describe: ({ agent }) => describeTool('Bash', { command: pickWith(agent.project.commands, agent.rng) }) },
  { below: 0.88, describe: ({ agent }) => describeTool('WebSearch', { query: pickWith(agent.project.queries, agent.rng) }) },
  { below: 0.91, describe: () => describeTool('WebFetch', { url: 'https://developer.mozilla.org/pt-BR/docs/Web' }) },
  { below: 0.95, describe: () => SPECIAL.think() },
];

/** Draws the next tool use of an agent. The roll comes first, then the file, then whatever the chosen tool draws. */
export function randomTool(agent: SimAgent): ActivityDescription {
  const roll = agent.rng();
  const file = pickWith(agent.project.files, agent.rng);
  const draw: ToolDraw = { agent, path: `${ROOT}/${agent.project.name}/${file}` };
  const rule = TOOL_ROLLS.find((candidate) => roll < candidate.below);
  return rule ? rule.describe(draw) : describeTool('TodoWrite', { todos: agent.info.tasks.map((task) => ({ status: task.status })) });
}
