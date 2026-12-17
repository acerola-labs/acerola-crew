// Requests for approval from Codex (PermissionRequest hook of mod/crew-codex/hook.mjs): title, summary and arguments
// by the tool names Codex sends in the hook (0.162):
// - Bash: {command, description?}. Network access also arrives as Bash, with description "network-access <target>";
//   exec_command (request from the parallel channel, app-server: {command}) is treated as Bash;
// - apply_patch: {command: <the patch>} ("*** Begin Patch", "*** Update File: <path>", -/+ lines): goes as a diff;
// - request_permissions: {reason, permissions};
// - mcp__<server>__<tool>: the arguments of the MCP tool;
// - write_stdin: {session_id, chars, ...}. Here `session_id` is the id of a PROCESS (the terminal the agent types
//   into), not the id of the session; `chars` can be a password typed into a prompt: the title only says the size, and
//   the text (masked) stays in the detail, which only comes out through GET /api/permissions/:id.
// Everything is masked (maskedCut, before any cut) and cut as in the terminal.
import { basename, describeTool, maskedCut, truncate } from '../../shared/activity/activity.module';
import type { TerminalInputKind } from '../../shared/types.type';
import { TITLE_ARG_MAX, toolView } from '../sources/terminal.module';
import { tr } from '../../shared/i18n.module';

/** Summary of a Codex request: what goes into PermissionRequestInfo (title, text, icon, input, inputKind). */
export interface CodexToolView {
  title: string;
  text: string;
  icon: string;
  input?: string;
  inputKind?: TerminalInputKind;
}

type Rec = Record<string, unknown>;

/** Size of the summary (the same as the one for activities). */
const TEXT_MAX = 46;
/**
 * Limits for the command and the other free texts before the mask: describeTool cuts (e.g. the rg pattern) before masking,
 * and a token cut in half escapes the mask. So everything that goes into it is already masked.
 */
const COMMAND_MASK_MAX = 8_000;
const FIELD_MASK_MAX = 2_000;
/** Prefix of the Bash description in a network access request. */
const NETWORK = /^network-access\s+(\S[\s\S]*)$/;
const PATCH_FILE = /^\*\*\* (Add|Update|Delete) File: (.+)$/gm;

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** One masked and cut line. */
function line(text: string, max: number): string {
  return maskedCut(text, max);
}

/** Masked free text (with a limit), for describeTool: masks before cutting at the limit. */
function masked(text: string, max = FIELD_MASK_MAX): string {
  return maskedCut(text).slice(0, max);
}

/** The text fields (1st level) masked, for describeTool: the command with its own limit, the others with the text limit. */
function maskedFields(input: Rec): Rec {
  const out: Rec = {};
  for (const [key, value] of Object.entries(input))
    out[key] = typeof value === 'string' ? masked(value, key === 'command' ? COMMAND_MASK_MAX : FIELD_MASK_MAX) : value;
  return out;
}

/** Text masked and cut as the terminal shows the arguments (the same treatment as the Bash command). */
function shown(raw: string | undefined, inputKind: TerminalInputKind): Pick<CodexToolView, 'input' | 'inputKind'> {
  const input = raw?.trim() ? toolView('Bash', { command: raw }).input : undefined;
  return input ? { input, inputKind } : {};
}

function relPath(path: string, cwd: string | undefined): string {
  if (!cwd || !path.startsWith('/')) return path;
  const base = cwd.replace(/\/+$/, '');
  return base && path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}

/** Files of an apply_patch patch, in order. */
export function patchFiles(patch: string | undefined): Array<{ op: 'Add' | 'Update' | 'Delete'; path: string }> {
  if (!patch) return [];
  return [...patch.slice(0, 200_000).matchAll(PATCH_FILE)].map((match) => ({
    op: match[1] as 'Add' | 'Update' | 'Delete',
    path: match[2].trim(),
  }));
}

/** Text of write_stdin with the control characters visible ("y\n", "\u0003"). */
function escaped(chars: string): string {
  return JSON.stringify(chars.slice(0, 2_000)).slice(1, -1);
}

/** Start of the title of a network request in the server's language ("Rede(", "Network("…): the title comes out translated. */
export function networkTitlePrefix(): string {
  return tr('Rede({0})', ['\u0000']).split('\u0000')[0];
}

/** Target of a network access request (the Bash description starts with "network-access"); otherwise undefined. */
export function networkTarget(input: Rec): string | undefined {
  return NETWORK.exec(str(input.description)?.trim() ?? '')?.[1];
}

/** A Codex tool call to describe: its name, the arguments the hook sent and the working directory. */
interface CodexCall {
  tool: string;
  input: Rec;
  cwd?: string;
}

type CodexBuilder = (call: CodexCall) => CodexToolView;

/** Network access (Bash with description "network-access <target>"). */
function networkView(target: string, command: string | undefined): CodexToolView {
  return {
    title: tr('Rede({0})', [line(target, TITLE_ARG_MAX)]),
    text: line(tr('Acessar a rede: {0}', [target]), TEXT_MAX),
    icon: '🌐',
    ...shown(command, 'command'),
  };
}

/** Bash and exec_command: the command as the terminal shows it, with the summary of describeTool. */
const bashView: CodexBuilder = ({ input, cwd }) => {
  const command = str(input.command);
  const target = networkTarget(input);
  if (target) return networkView(target, command);
  const view = toolView('Bash', { command: command ?? '' }, cwd);
  const description = str(input.description);
  const desc = describeTool('Bash', {
    command: masked(command ?? '', COMMAND_MASK_MAX),
    description: description === undefined ? undefined : masked(description),
  });
  return { title: view.title, text: desc.text, icon: desc.icon, ...shown(command, 'command') };
};

type PatchFile = ReturnType<typeof patchFiles>[number];

/** Summary text and icon of a patch, by the operation of its single file (or by the count when there are several). */
const PATCH_SUMMARY: Record<PatchFile['op'], (name: string) => [string, string]> = {
  Add: (name) => [tr('Criando {0}', [name]), '📝'],
  Delete: (name) => [tr('Apagando {0}', [name]), '🗑️'],
  Update: (name) => [tr('Editando {0}', [name]), '✏️'],
};

/** Text and icon of an apply_patch request. */
function patchSummary(files: PatchFile[]): [string, string] {
  const first = files[0];
  if (files.length > 1) return [tr('Editando {0} arquivos', [files.length]), '✏️'];
  if (!first) return [tr('Aplicando um patch'), '✏️'];
  return PATCH_SUMMARY[first.op](line(basename(first.path), TEXT_MAX));
}

/** apply_patch: the files it touches in the title and the patch as a diff. */
const applyPatchView: CodexBuilder = ({ input, cwd }) => {
  const patch = str(input.command) ?? str(input.patch) ?? str(input.input);
  const files = patchFiles(patch);
  const first = files[0];
  const more = files.length > 1 ? ` +${files.length - 1}` : '';
  const title = first ? `apply_patch(${line(relPath(first.path, cwd), TITLE_ARG_MAX)}${more})` : 'apply_patch';
  const [text, icon] = patchSummary(files);
  return { title, text: truncate(text, TEXT_MAX), icon, ...shown(patch, 'diff') };
};

const requestPermissionsView: CodexBuilder = ({ tool, input, cwd }) => ({
  ...toolView(tool, input, cwd),
  text: tr('Pedindo mais permissões'),
  icon: '🔐',
});

/** write_stdin: only the size in the title; the text (masked, control characters visible) stays in the detail. */
const writeStdinView: CodexBuilder = ({ input }) => {
  const chars = typeof input.chars === 'string' ? input.chars : '';
  const title = chars ? `write_stdin(${chars.length} caractere${chars.length === 1 ? '' : 's'})` : 'write_stdin';
  return { title, text: tr('Digitando num processo do terminal'), icon: '⌨️', ...shown(chars ? escaped(chars) : undefined, 'text') };
};

/** Any other tool (MCP, ...): the terminal's view, with the summary of describeTool over the masked fields. */
const genericView: CodexBuilder = ({ tool, input, cwd }) => {
  const view = toolView(tool, input, cwd);
  const desc = describeTool(tool, maskedFields(input));
  return { ...view, text: desc.text, icon: desc.icon };
};

const BUILDERS: Record<string, CodexBuilder> = {
  Bash: bashView,
  exec_command: bashView,
  apply_patch: applyPatchView,
  request_permissions: requestPermissionsView,
  write_stdin: writeStdinView,
};

/** Title, summary and arguments of a Codex request (the view of a permission request). */
export function codexToolView(tool: string, input: Rec, cwd?: string): CodexToolView {
  const builder = Object.hasOwn(BUILDERS, tool) ? BUILDERS[tool] : genericView;
  return builder({ tool, input, cwd });
}
