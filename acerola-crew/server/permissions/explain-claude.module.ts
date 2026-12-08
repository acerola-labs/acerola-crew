// Optional refinement of the plain-language explanation (CREW_EXPLICAR=claude): the server asks the Claude Code of this
// computer (`claude -p --model haiku`) for a better sentence for the `what`, on top of the automatic explanation in
// shared/explain.ts. Off by default: it uses the plan of whoever runs the Crew (one short call per request) and takes a
// few seconds. Rules:
// - only the text changes: the risk (low/medium/high) stays the heuristic's, never the model's;
// - 8 s timeout; without a response, with an error or a strange response (empty, too long, several lines), the automatic
//   text stays;
// - cache per request (tool + arguments): the same request repeated does not call the model again;
// - `--bare` and `--no-session-persistence`: the call does not run hooks (it does not create another permission request),
//   does not load plugins or MCP, and leaves no transcript (it does not turn into an agent in the office);
// - what goes to the model is what the card already shows (masked title, automatic explanation, command/diff cut), never
//   the whole `input`.
import { spawn } from 'node:child_process';
import type { PermissionRequestInfo, PlainExplanation } from '../../shared/types.type';
import { tr } from '../../shared/i18n.module';

/** How long the refinement call may take before the automatic text is kept. */
export const REFINE_TIMEOUT_MS = 8_000;
/** Maximum size of the refined `what` (the card shows one or two lines). */
export const REFINE_MAX = 260;
const INPUT_MAX = 1_200;
const CACHE_MAX = 200;

/** Options of createClaudeRefiner. */
export interface RefineOptions {
  /** Executable of Claude Code (server/claude-bin.ts). */
  claudeBin: string;
  model?: string;
  timeoutMs?: number;
  /** For the tests: runs another program instead of `claude`. */
  run?: Runner;
}

/** Runs a command with a text on stdin and returns the stdout (rejects with an error, a non-zero code or an expired timeout). */
export type Runner = (bin: string, args: string[], stdin: string, timeoutMs: number) => Promise<string>;

/** The prompt sent to the model, written in Portuguese, with what the card already shows. */
export function refinePrompt(info: Pick<PermissionRequestInfo, 'tool' | 'title' | 'input'>, plain: PlainExplanation): string {
  const input = (info.input ?? '').slice(0, INPUT_MAX);
  return [
    tr(
      'Você explica, para uma pessoa que não é programadora, o que um agente de IA quer fazer no computador dela. Ela vai aprovar ou recusar pelo que você escrever.',
    ),
    tr(
      'Responda com UMA frase em português do Brasil, simples e direta, de até 200 caracteres, começando com "O agente quer". Descreva arquivos e pastas em palavras (nome do arquivo e onde fica), nunca com o caminho inteiro. Não invente nada que não esteja abaixo. Não fale do risco. Não use markdown nem aspas.',
    ),
    '',
    tr('Ferramenta: {0}', [info.tool]),
    tr('Título técnico: {0}', [info.title]),
    tr('Explicação automática (melhore-a): {0}', [plain.what]),
    input ? tr('Argumentos (cortados):\n{0}', [input]) : '',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

/** Is the response usable? One line, a reasonable size, no markdown. */
export function acceptRefined(raw: string): string | undefined {
  const text = raw
    .trim()
    .replace(/^["“”']+|["“”']+$/g, '')
    .trim();
  if (!text || text.includes('\n') || text.length > REFINE_MAX || text.length < 12) return undefined;
  if (/^[#*`>-]/.test(text) || /```/.test(text)) return undefined;
  return text;
}

/** Cache key: the tool and the shown arguments (the request id changes on every attempt). */
function cacheKey(info: Pick<PermissionRequestInfo, 'tool' | 'title' | 'input'>): string {
  return `${info.tool}\u0000${info.title}\u0000${info.input ?? ''}`;
}

const defaultRun: Runner = (bin, args, stdin, timeoutMs) =>
  new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
    });
    let out = '';
    let err = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      child.kill('SIGKILL');
      reject(new Error(tr('tempo esgotado ({0} s)', [Math.round(timeoutMs / 1000)])));
    }, timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString('utf8')));
    child.on('error', (spawnError) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(spawnError);
    });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(err.trim().split('\n').pop() || tr('código {0}', [code ?? '?'])));
    });
    child.stdin.end(stdin);
  });

/**
 * Creates the refiner for RegistryOptions.refine: returns the refined `what` or undefined (the automatic one stays). Never
 * rejects because of a bad response; rejects only on an execution error (the registry logs it once).
 */
export function createClaudeRefiner(
  opts: RefineOptions,
): (info: PermissionRequestInfo, plain: PlainExplanation) => Promise<string | undefined> {
  const run = opts.run ?? defaultRun;
  const model = opts.model ?? 'haiku';
  const timeoutMs = opts.timeoutMs ?? REFINE_TIMEOUT_MS;
  const cache = new Map<string, Promise<string | undefined>>();
  return (info, plain) => {
    const key = cacheKey(info);
    const hit = cache.get(key);
    if (hit) return hit;
    const args = ['-p', '--bare', '--no-session-persistence', '--model', model, '--output-format', 'text', '--tools', ''];
    const promise = run(opts.claudeBin, args, refinePrompt(info, plain), timeoutMs).then(acceptRefined);
    cache.set(key, promise);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    // Execution failure: leaves the cache (the next attempt runs again) and goes up for the registry to log it.
    promise.catch(() => cache.delete(key));
    return promise;
  };
}
