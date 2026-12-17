// Commands and file changes of the Codex terminal: the Bash entry with its result, and the Write/Edit entry with its diff.
import { tr } from '../../../../shared/i18n.module';
import { marked, prepare, toolView, INPUT_MAX } from '../../terminal.module';
import { fileChanges, patchFiles, type FileChangeEntry } from '../rollout/rollout.util';
import type { ParserState } from './state.type';
import { bashView } from './view.util';

/** Where an entry comes from: its id and the time of its line. */
export interface EntryRef {
  id: string;
  at: number;
}

/** A command that ended: what was run, what it printed, and how it ended. */
export interface CommandRun {
  cmd: unknown;
  output: string;
  exitCode: number | undefined;
  status: string | undefined;
}

/** Records the Bash entry of a command and its result (declined, failed or done). */
export function recordCommand(state: ParserState, ref: EntryRef, run: CommandRun): void {
  const { writer } = state;
  // Ended by Codex itself at the end of the turn (0.160.1: exit code -1 after task_complete, with or without output), as in
  // rollout.ts: it is not a command of the agent, nor an error; it is left out.
  if (state.turnOpen === false && run.exitCode === -1) return;
  writer.tool(ref.id, ref.at, 'Bash', bashView(run.cmd, state.cwd));
  if (run.status === 'declined') return writer.result(ref.id, ref.at, tr('Recusado pelo usuário'), true);
  const failed = run.status === 'failed' || (run.exitCode !== undefined && run.exitCode !== 0);
  const text =
    failed && run.exitCode !== undefined && run.exitCode !== 0 ? tr('Código de saída {0}\n{1}', [run.exitCode, run.output]) : run.output;
  writer.result(ref.id, ref.at, text, failed);
}

/** Path relative to the cwd (as the Claude terminal's Read shows it). */
function relativePath(cwd: string | undefined, path: string): string {
  return toolView('Read', { file_path: path }, cwd).title.replace(/^Read\(|\)$/g, '');
}

/** "Edit(a.ts)", "Edit(a.ts, b.ts)" or "Edit(a.ts and 2 more)": the same rule in apply_patch and FileChange (twins by id). */
function filesTitle(cwd: string | undefined, tool: string, paths: string[]): string {
  const names = paths.map((path) => relativePath(cwd, path));
  const arg = names.length > 2 ? tr('{0} e mais {1}', [names[0], names.length - 1]) : names.join(', ');
  return arg ? `${tool}(${arg})` : tool;
}

/** The label of each kind of change in the diff header. */
const CHANGE_LABEL: Record<FileChangeEntry['kind'], () => string> = {
  add: () => tr('Novo'),
  delete: () => tr('Apagado'),
  update: () => tr('Alterado'),
};

/** The diff block of one file change: its header and the body (added/removed lines are prefixed with + or -). */
function changeBlock(cwd: string | undefined, change: FileChangeEntry): string {
  const moved = change.movePath ? ` → ${relativePath(cwd, change.movePath)}` : '';
  const head = `*** ${CHANGE_LABEL[change.kind]()}: ${relativePath(cwd, change.path)}${moved}`;
  const mark = change.kind === 'add' ? '+' : '-';
  const body =
    change.kind === 'update'
      ? change.text
      : change.text
          .replace(/\n$/, '')
          .split('\n')
          .map((line) => `${mark} ${line}`)
          .join('\n');
  return `${head}\n${body}`;
}

/** Records the Write/Edit entry of a FileChange item and, when it was declined or failed, its result. */
export function recordFileChange(state: ParserState, ref: EntryRef, change: { raw: unknown; status: string | undefined }): void {
  const { writer, cwd } = state;
  const changes = fileChanges(change.raw);
  const tool = changes.length && changes.every((entry) => entry.kind === 'add') ? 'Write' : 'Edit';
  const diff = changes
    .slice(0, 12)
    .map((entry) => changeBlock(cwd, entry))
    .join('\n');
  const input = diff.trim() ? marked(prepare(diff, INPUT_MAX, Infinity, false)) : '';
  const title = filesTitle(
    cwd,
    tool,
    changes.map((entry) => entry.movePath ?? entry.path),
  );
  writer.tool(ref.id, ref.at, tool, input ? { title, input, inputKind: 'diff' } : { title });
  if (change.status === 'declined') writer.result(ref.id, ref.at, tr('Recusado pelo usuário'), true);
  else if (change.status === 'failed') writer.result(ref.id, ref.at, tr('A mudança não foi aplicada'), true);
}

/** Records the Write/Edit entry of an apply_patch call, with the patch as the diff. */
export function recordPatch(state: ParserState, ref: EntryRef, patch: string): void {
  const files = patchFiles(patch);
  const tool = files.length && files.every((file) => file.kind === 'add') ? 'Write' : 'Edit';
  const title = filesTitle(
    state.cwd,
    tool,
    files.map((file) => file.path),
  );
  const input = patch.trim() ? marked(prepare(patch, INPUT_MAX, Infinity, false)) : '';
  state.writer.tool(ref.id, ref.at, tool, input ? { title, input, inputKind: 'diff' } : { title });
}
