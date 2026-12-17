// Fake permission requests (and questions) of the demo mode (answering through the office without real sessions), from
// Claude Code and Codex (approval only, no "always allow"; through the hook, with a deadline, or the parallel channel).
// Pure: used by the simulator on the server (CREW_DEMO=1) and in the browser (?mock=1).
import type { CodexDecision, PermissionRequestInfo } from '../types.type';
import { describeTool } from '../activity/activity.module';
import { explainForLayperson } from '../explain/explain.module';
import { tr } from '../i18n.module';

/** The fake project a request is drawn for. */
export interface DemoPermissionSource {
  /** Files of the fake project (relative to the root). */
  files: readonly string[];
  /** Terminal commands of the fake project. */
  commands: readonly string[];
  /** Folder of the fake project (so the explanation can say "in project X"). */
  cwd?: string;
}

/** Adds the layperson explanation of a fake request (the same function the server uses). */
function withPlain(request: PermissionRequestInfo, input: unknown, source: DemoPermissionSource): PermissionRequestInfo {
  const plain = explainForLayperson(request.tool, input, { project: source.cwd ?? '/projetos/demo', home: '/Users/voce' });
  return plain ? { ...request, plain } : request;
}

/** How long the fake "hook" waits before handing the request back to the terminal. */
export const DEMO_PERMISSION_MS = 5 * 60_000;

/** Lines of a fake diff, in the terminal format ("- old" / "+ new"). */
const DEMO_DIFFS: readonly string[][] = [
  ['- const total = items.reduce((s, i) => s + i.price, 0);', '+ const total = items.reduce((s, i) => s + i.price * i.qty, 0);', '+ if (total < 0) throw new Error("total inválido");'],
  ['- export const TIMEOUT = 5_000;', '+ export const TIMEOUT = 15_000;'],
  ['- <button onClick={save}>Salvar</button>', '+ <button onClick={save} disabled={saving}>', '+   {saving ? "Salvando…" : "Salvar"}', '+ </button>'],
];

/** A fake AskUserQuestion question. */
interface DemoQuestion {
  header: string;
  question: string;
  multiSelect?: boolean;
  options: Array<{ label: string; description?: string }>;
}

/** Fake AskUserQuestion questions: one single-choice and one where several can be ticked. */
const DEMO_QUESTIONS: readonly DemoQuestion[][] = [
  [
    {
      header: 'Cache',
      question: tr('Onde guardo o cache das sessões de login?'),
      options: [
        { label: 'Redis', description: tr('Rápido, e já roda no docker-compose do projeto') },
        { label: 'PostgreSQL', description: tr('Uma tabela a mais no banco que já existe') },
        { label: tr('Memória'), description: tr('Mais simples, mas some quando o servidor reinicia') },
      ],
    },
    {
      header: tr('Testes'),
      question: tr('Quais testes eu rodo antes do commit?'),
      multiSelect: true,
      options: [
        { label: tr('Unidade'), description: tr('npm test, cerca de 40 s') },
        { label: tr('Integração'), description: tr('Sobe um banco de teste no Docker') },
        { label: 'E2E', description: tr('Playwright no navegador, uns 5 min') },
      ],
    },
  ],
  [
    {
      header: tr('Erro de rede'),
      question: tr('Como trato a falha de rede no checkout?'),
      options: [
        { label: tr('Tentar de novo'), description: tr('Até 3 tentativas, com espera crescente') },
        { label: tr('Avisar o cliente'), description: tr('Mensagem com um botão para tentar de novo') },
        { label: tr('Guardar e enviar depois'), description: tr('Fila local até a conexão voltar') },
      ],
    },
    {
      header: tr('Telas'),
      question: tr('Em quais telas aplico a mudança?'),
      multiSelect: true,
      options: [{ label: tr('Carrinho') }, { label: tr('Pagamento') }, { label: tr('Confirmação do pedido') }],
    },
  ],
];

/** The questions as text, the way the terminal shows the AskUserQuestion arguments. */
function questionsText(questions: readonly DemoQuestion[]): string {
  const lines = (question: DemoQuestion): string =>
    [question.question, ...question.options.map((option) => `  - ${option.label}${option.description ? `: ${option.description}` : ''}`)].join('\n');
  return questions.map(lines).join('\n\n');
}

/** Kind of fake request: permission (command, edit, page) or an AskUserQuestion question. */
export type DemoPermissionKind = 'permission' | 'question';

/** Where the roll lands for each kind of Claude Code request. */
const QUESTION_ROLL_FROM = 0.9;
const COMMAND_ROLL_BELOW = 0.55;
const EDIT_ROLL_BELOW = 0.8;
const FETCH_URL = 'https://developer.mozilla.org/pt-BR/docs/Web/API/Fetch_API';

/** What every fake request of one channel shares. */
interface RequestBase {
  id: string;
  createdAt: number;
  expiresAt: number;
}

/** Draws one item uniformly with the given generator. */
function pickFrom<T>(items: readonly T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)];
}

/** A fake AskUserQuestion request. */
function questionRequest(base: RequestBase, rng: () => number): PermissionRequestInfo {
  const questions = pickFrom(DEMO_QUESTIONS, rng);
  const description = describeTool('AskUserQuestion', { questions });
  return {
    ...base,
    tool: 'AskUserQuestion',
    title: `AskUserQuestion(${questions[0].question})`,
    text: description.text,
    icon: description.icon,
    input: questionsText(questions),
    inputKind: 'text',
    questions: description.questions,
  };
}

/** A fake Bash request, with the "always allow" suggestion Claude Code usually offers for commands. */
function commandRequest(base: RequestBase, source: DemoPermissionSource, rng: () => number): PermissionRequestInfo {
  const command = pickFrom(source.commands, rng);
  const description = describeTool('Bash', { command });
  const prefix = command.split(/\s+/).slice(0, 2).join(' ');
  const request: PermissionRequestInfo = {
    ...base,
    tool: 'Bash',
    title: `Bash(${command})`,
    text: description.text,
    icon: description.icon,
    input: command,
    inputKind: 'command',
    suggestions: [{ index: 0, rules: [`Bash(${prefix}:*)`], destination: 'localSettings' }],
  };
  return withPlain(request, { command }, source);
}

/** A fake Edit request with a fake diff. */
function editRequest(base: RequestBase, source: DemoPermissionSource, rng: () => number): PermissionRequestInfo {
  const file = pickFrom(source.files, rng);
  const description = describeTool('Edit', { file_path: file });
  const request: PermissionRequestInfo = {
    ...base,
    tool: 'Edit',
    title: `Edit(${file})`,
    text: description.text,
    icon: description.icon,
    input: pickFrom(DEMO_DIFFS, rng).join('\n'),
    inputKind: 'diff',
  };
  return withPlain(request, { file_path: file }, source);
}

/** A fake WebFetch request. */
function fetchRequest(base: RequestBase, source: DemoPermissionSource): PermissionRequestInfo {
  const description = describeTool('WebFetch', { url: FETCH_URL });
  const request: PermissionRequestInfo = {
    ...base,
    tool: 'WebFetch',
    title: `WebFetch(${FETCH_URL})`,
    text: description.text,
    icon: description.icon,
    input: tr('Resuma como tratar erros de rede com fetch'),
    inputKind: 'text',
    suggestions: [{ index: 0, rules: ['WebFetch(domain:developer.mozilla.org)'], destination: 'localSettings' }],
  };
  return withPlain(request, { url: FETCH_URL }, source);
}

/** The roll that picks the kind of request: forced by `kind` (tests and screenshots) or drawn. */
function rollFor(rng: () => number, kind?: DemoPermissionKind): number {
  if (kind === 'question') return 1;
  return kind === 'permission' ? rng() * QUESTION_ROLL_FROM : rng();
}

/**
 * A fake request (terminal command, file edit, page read or AskUserQuestion question), with the "always allow"
 * suggestion Claude Code usually offers for commands. `kind` forces the kind (tests and screenshots); without it, it is drawn.
 */
// quality-allow: positional signature kept, the existing permission.module.test.ts and the simulator call it this way
export function demoPermission(id: string, src: DemoPermissionSource, rng: () => number, now: number, kind?: DemoPermissionKind): PermissionRequestInfo {
  const roll = rollFor(rng, kind);
  const base = { id, createdAt: now, expiresAt: now + DEMO_PERMISSION_MS };
  if (roll >= QUESTION_ROLL_FROM) return questionRequest(base, rng);
  if (roll < COMMAND_ROLL_BELOW && src.commands.length) return commandRequest(base, src, rng);
  if (roll < EDIT_ROLL_BELOW && src.files.length) return editRequest(base, src, rng);
  return fetchRequest(base, src);
}

/**
 * How long the Codex "hook" waits for the office decision (CREW_CODEX_PERMISSION_TIMEOUT, default 25 s). After that
 * Codex follows the normal flow and the approval shows up in the terminal.
 */
export const DEMO_CODEX_PERMISSION_MS = 25_000;

/** Fake network destinations (Codex asks for network access as a Bash with the description "network-access <target>"). */
const DEMO_NETWORK: ReadonlyArray<[host: string, command: string]> = [
  ['registry.npmjs.org', 'npm install'],
  ['pypi.org', 'pip install -r requirements.txt'],
  ['api.github.com', 'gh pr view --json title'],
];

/** The diff of an apply_patch in the Codex format (Begin/End Patch, "-old" and "+new" lines). */
export function demoPatchText(file: string, lines: readonly string[], add = false): string {
  const body = lines.map((line) => (line.startsWith('- ') ? `-${line.slice(2)}` : line.startsWith('+ ') ? `+${line.slice(2)}` : add ? `+${line}` : ` ${line}`));
  return ['*** Begin Patch', `*** ${add ? 'Add' : 'Update'} File: ${file}`, ...(add ? [] : ['@@']), ...body, '*** End Patch'].join('\n');
}

/** Parallel channel: the decisions the app-server offers on an apply_patch (fileChange). */
const DEMO_PATCH_DECISIONS: readonly CodexDecision[] = ['accept', 'acceptForSession', 'decline', 'cancel'];
/**
 * Parallel channel: on a command, Codex offers the execpolicy amendment in place of "for this session", and Crew only
 * knows the four decisions (the amendment is left out).
 */
const DEMO_COMMAND_DECISIONS: readonly CodexDecision[] = ['accept', 'decline', 'cancel'];

const CODEX_PATCH_ROLL_BELOW = 0.3;
const CODEX_NETWORK_ROLL_BELOW = 0.45;
const DEFAULT_CODEX_COMMAND = 'npm test';

/** The channel a Codex request arrives through: the blocking hook (with a deadline) or the parallel channel (without). */
type CodexMode = 'blocking' | 'parallel';

/** What every Codex request of one channel shares; the parallel channel has no deadline, as in the registry. */
function codexBase(id: string, now: number, mode: CodexMode): RequestBase & Pick<PermissionRequestInfo, 'provider' | 'mode'> {
  // 'parallel': no deadline, like the registry (neither the clock nor the page read the expiresAt of these requests).
  return mode === 'parallel'
    ? { id, provider: 'codex', mode: 'parallel', createdAt: now, expiresAt: Number.MAX_SAFE_INTEGER }
    : { id, provider: 'codex', createdAt: now, expiresAt: now + DEMO_CODEX_PERMISSION_MS };
}

/** A Codex shell command request (`exec_command` on the parallel channel, with its decisions). */
function codexCommandRequest(base: ReturnType<typeof codexBase>, command: string, mode: CodexMode): PermissionRequestInfo {
  const description = describeTool('Bash', { command });
  const parallel = mode === 'parallel';
  const request: PermissionRequestInfo = {
    ...base,
    tool: parallel ? 'exec_command' : 'Bash',
    title: `Bash(${command})`,
    text: description.text,
    icon: description.icon,
    input: command,
    inputKind: 'command',
  };
  return parallel ? { ...request, decisions: [...DEMO_COMMAND_DECISIONS] } : request;
}

/** A Codex apply_patch request (the patch is what gets approved). */
function codexPatchRequest(base: ReturnType<typeof codexBase>, source: DemoPermissionSource, rng: () => number, mode: CodexMode): PermissionRequestInfo {
  const file = pickFrom(source.files, rng);
  const description = describeTool('Edit', { file_path: file });
  const patch = demoPatchText(file, pickFrom(DEMO_DIFFS, rng));
  const request = withPlain({ ...base, tool: 'apply_patch', title: `apply_patch(${file})`, text: description.text, icon: description.icon, input: patch, inputKind: 'diff' }, { command: patch }, source);
  return mode === 'parallel' ? { ...request, decisions: [...DEMO_PATCH_DECISIONS] } : request;
}

/** A Codex network access request: a Bash with the "network-access <host>" description (on the parallel channel it is just the command). */
function codexNetworkRequest(base: ReturnType<typeof codexBase>, source: DemoPermissionSource, rng: () => number, mode: CodexMode): PermissionRequestInfo {
  const [host, command] = pickFrom(DEMO_NETWORK, rng);
  if (mode === 'parallel') return codexCommandRequest(base, command, mode);
  const request: PermissionRequestInfo = { ...base, tool: 'Bash', title: `Bash(${command})`, text: tr('Acesso à rede: {0}', [host]), icon: '🌐', input: command, inputKind: 'command' };
  return withPlain(request, { command, description: `network-access ${host}` }, source);
}

/**
 * A fake Codex approval request: terminal command, apply_patch or network access. No "always allow" suggestions and
 * never a question. `mode` = how the request arrives: 'blocking' (default) = PermissionRequest hook, with a short
 * deadline; 'parallel' = the app-server parallel channel (TUI linked to the daemon), without a deadline, with the
 * channel decisions and the command as `exec_command` (network access arrives as the command itself). The draws
 * are the same in both modes.
 */
// quality-allow: positional signature kept, the existing permission.module.test.ts and the simulator call it this way
export function demoCodexPermission(id: string, src: DemoPermissionSource, rng: () => number, now: number, mode: CodexMode = 'blocking'): PermissionRequestInfo {
  const roll = rng();
  const base = codexBase(id, now, mode);
  if (roll < CODEX_PATCH_ROLL_BELOW && src.files.length) return codexPatchRequest(base, src, rng, mode);
  if (roll < CODEX_NETWORK_ROLL_BELOW) return codexNetworkRequest(base, src, rng, mode);
  const command = src.commands.length ? pickFrom(src.commands, rng) : DEFAULT_CODEX_COMMAND;
  const request = codexCommandRequest(base, command, mode);
  return mode === 'parallel' ? request : withPlain(request, { command }, src);
}
