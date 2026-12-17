// Per-kind builders of the demo terminal: how each kind of activity (read, edit, search, web...) becomes terminal entries.
// Each builder returns false when it lacks what it needs (no detail), and the generic tool entry applies then.
import type { Activity, TerminalEntry } from '../../types.type';
import { hash32 } from '../../hash.util';
import { tr } from '../../i18n.module';
import { editPairsFor, snippetFor, SUMMARIES, THOUGHTS } from './content.data';
import type { EntryBuilder, EntryInput } from './context.type';
import { pushPatchCall, pushShellCall, pushToolCall } from './calls.util';
import {
  afterColon,
  baseNameOf,
  extensionOf,
  numberBetween,
  pascalCase,
  pickBySeed,
  pickFiles,
  quoted,
  relativeTo,
  startsWithText,
} from './seed.util';

/** The made-up code of a file, by its extension and name. */
function snippetOf(file: string): string[] {
  return snippetFor(extensionOf(file), pascalCase(baseNameOf(file)));
}

/** A system entry of an activity. */
function systemEntry(activity: Activity, text: string, level: 'info' | 'warn' | 'error', detail?: string): TerminalEntry {
  return { kind: 'system', id: `${activity.id}:s`, at: activity.at, text, level, ...(detail ? { detail } : {}) };
}

/** An assistant entry of an activity. */
function assistantEntry(activity: Activity, text: string): TerminalEntry {
  return { kind: 'assistant', id: `${activity.id}:a`, at: activity.at, text };
}

const buildPrompt: EntryBuilder = ({ activity, out, detail }) => {
  out.push({ kind: 'user', id: `${activity.id}:u`, at: activity.at, text: detail ?? quoted(activity.text) ?? activity.text });
  return true;
};

const buildThink: EntryBuilder = ({ activity, out, seed }) => {
  const thinking = startsWithText(activity.text, tr('Pensando'));
  const drawn = seed % 3 === 0 ? undefined : pickBySeed(THOUGHTS, seed >>> 3);
  const text = thinking ? drawn : tr('Os subagentes terminaram; vou juntar o que cada um encontrou.');
  const base = { kind: 'thinking' as const, id: `${activity.id}:k`, at: activity.at };
  out.push(text ? { ...base, text } : base);
  return true;
};

const buildRespond: EntryBuilder = ({ activity, out, detail }) => {
  out.push(assistantEntry(activity, detail ?? tr('Encontrei o ponto do problema; vou ajustar agora.')));
  return true;
};

const buildRead: EntryBuilder = ({ activity, index, ctx, out, seed, detail }) => {
  if (!detail?.startsWith('/')) return false;
  const file = relativeTo(detail, ctx);
  const lines = snippetOf(file);
  if (ctx.codex) {
    pushShellCall({ out, activity, index, command: `sed -n '1,${lines.length + 40}p' ${file}`, seed, ctx, output: lines.join('\n') });
    return true;
  }
  pushToolCall({
    out,
    activity,
    tool: 'Read',
    title: `Read(${file})`,
    result: lines.map((line, lineIndex) => `${String(lineIndex + 1).padStart(6)}\t${line}`).join('\n'),
  });
  return true;
};

const buildEdit: EntryBuilder = ({ activity, ctx, out, seed, detail }) => {
  if (!detail?.startsWith('/')) return false;
  const file = relativeTo(detail, ctx);
  const pairs = editPairsFor(extensionOf(file));
  const [before, after] = pairs[seed % pairs.length];
  const lines = [...before.split('\n').map((line) => `- ${line}`), ...after.split('\n').map((line) => `+ ${line}`)];
  if (ctx.codex) pushPatchCall({ out, activity, file, lines, add: false });
  else
    pushToolCall({
      out,
      activity,
      tool: 'Edit',
      title: `Edit(${file})`,
      result: tr('Arquivo atualizado: {0}', [file]),
      input: { input: lines.join('\n'), inputKind: 'diff' },
    });
  return true;
};

const buildWrite: EntryBuilder = ({ activity, ctx, out, detail }) => {
  if (!detail?.startsWith('/')) return false;
  const file = relativeTo(detail, ctx);
  const lines = snippetOf(file);
  if (ctx.codex) {
    pushPatchCall({ out, activity, file, lines, add: true });
    return true;
  }
  const result = tr('Arquivo criado: {0} ({1} linhas)', [file, lines.length]);
  pushToolCall({
    out,
    activity,
    tool: 'Write',
    title: `Write(${file})`,
    result,
    input: { input: lines.map((line) => `+ ${line}`).join('\n'), inputKind: 'diff' },
  });
  return true;
};

/** A file-name search (Glob; `rg --files` for Codex). */
function buildGlobSearch({ activity, index, ctx, out, seed }: EntryInput, pattern: string): void {
  const ext = /\*\.(\w+)$/.exec(pattern)?.[1];
  const known = ctx.pool.filter((file) => !ext || file.endsWith(`.${ext}`));
  const found = known.length ? known : [`src/index.${ext}`, `src/app.${ext}`];
  if (ctx.codex) pushShellCall({ out, activity, index, command: `rg --files -g '${pattern}'`, seed, ctx, output: found.join('\n') });
  else pushToolCall({ out, activity, tool: 'Glob', title: `Glob(${pattern})`, result: found.join('\n') });
}

/** A content search (Grep; `rg -n` for Codex). */
function buildGrepSearch({ activity, index, ctx, out, seed }: EntryInput, pattern: string): void {
  const files = pickFiles(ctx.pool, seed, 1 + (seed % 3));
  const shown = /^\w+$/.test(pattern) ? `const resultado = ${pattern}(dados);` : pattern;
  const matches = files.map((file, k) => `${file}:${numberBetween(hash32(`${activity.id}:${k}`), 3, 180)}:  ${shown}`);
  if (ctx.codex)
    pushShellCall({ out, activity, index, command: `rg -n ${JSON.stringify(pattern)}`, seed, ctx, output: matches.join('\n') });
  else
    pushToolCall({
      out,
      activity,
      tool: 'Grep',
      title: `Grep(${pattern})`,
      result: matches.join('\n'),
      input: { input: '{\n  "output_mode": "content"\n}', inputKind: 'json' },
    });
}

const buildSearch: EntryBuilder = (input) => {
  const pattern = input.detail ?? quoted(input.activity.text);
  if (!pattern) return false;
  if (startsWithText(input.activity.text, 'Procurando {0}')) buildGlobSearch(input, pattern);
  else buildGrepSearch(input, pattern);
  return true;
};

const buildCommand: EntryBuilder = ({ activity, index, ctx, out, seed, detail }) => {
  if (!detail) return false;
  const command = detail.includes(' — ') ? detail.slice(detail.lastIndexOf(' — ') + 3) : detail;
  pushShellCall({ out, activity, index, command, seed, ctx });
  return true;
};

/** A web search: three fake results with URLs derived from the query. */
function buildWebSearch({ activity, ctx, out }: EntryInput, query: string): void {
  const slug = query
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const results = [tr('{0} — guia completo', [query]), tr('Documentação oficial: {0}', [query]), tr('Discussão no fórum: {0}', [query])];
  const urls = [`https://blog.example.com/${slug}`, `https://docs.example.com/${slug}`, `https://forum.example.com/t/${slug}`];
  const tool = ctx.codex ? 'web_search' : 'WebSearch';
  pushToolCall({
    out,
    activity,
    tool,
    title: `${tool}(${query})`,
    result: results.map((result, k) => `${k + 1}. ${result}\n   ${urls[k]}`).join('\n'),
  });
}

/** A page fetch (WebFetch; `curl` for Codex). */
function buildWebFetch({ activity, index, ctx, out, seed }: EntryInput, url: string): void {
  if (ctx.codex) {
    pushShellCall({
      out,
      activity,
      index,
      command: `curl -sL ${url} | head -n 40`,
      seed,
      ctx,
      output: '<!doctype html>\n<title>Fetch API</title>\n…',
    });
    return;
  }
  const result = tr('A página explica a API com exemplos; o trecho relevante confirma o formato esperado.');
  pushToolCall({
    out,
    activity,
    tool: 'WebFetch',
    title: `WebFetch(${url})`,
    result,
    input: { input: tr('Resuma o que importa para a nossa implementação'), inputKind: 'text' },
  });
}

const buildWeb: EntryBuilder = (input) => {
  const { activity, detail } = input;
  if (!detail) return false;
  if (startsWithText(activity.text, 'Pesquisando “{0}”')) buildWebSearch(input, detail);
  else if (/^https?:\/\//.test(detail)) buildWebFetch(input, detail);
  else pushShellCall({ out: input.out, activity, index: input.index, command: detail, seed: input.seed, ctx: input.ctx });
  return true;
};

const buildPlan: EntryBuilder = ({ activity, ctx, out, detail }) => {
  const [done = 0, total = ctx.agent.tasks.length] = (/(\d+)\/(\d+)/.exec(detail ?? '') ?? []).slice(1).map(Number);
  const list = ctx.agent.tasks.slice(0, total || undefined).map((task, k) => `${k < done ? '☒' : k === done ? '◐' : '☐'} ${task.title}`);
  const tool = ctx.codex ? 'update_plan' : 'TodoWrite';
  const title = total ? tr('{0}({1}/{2} concluídas)', [tool, done, total]) : tool;
  const result = ctx.codex ? 'Plan updated' : tr('Lista de tarefas atualizada');
  pushToolCall({ out, activity, tool, title, result, input: list.length ? { input: list.join('\n'), inputKind: 'text' } : undefined });
  return true;
};

const buildDelegate: EntryBuilder = ({ activity, ctx, out, detail }) => {
  const description = afterColon(activity.text);
  const type = ctx.codex ? 'worker' : detail?.split(' — ')[0];
  const tool = ctx.codex ? 'spawn_agent' : 'Agent';
  const result = tr('Subagentes trabalhando em paralelo; os resultados chegam quando terminarem.');
  const input = tr('{0}. Investigue o código de {1} e devolva um resumo curto com os arquivos envolvidos.', [description, ctx.project]);
  pushToolCall({
    out,
    activity,
    tool,
    title: `${tool}(${type ? `${type}: ` : ''}${description})`,
    result,
    input: { input, inputKind: 'text' },
  });
  return true;
};

/** The text of a "waiting" entry: waiting for the user, interrupted by the user, or the activity text itself. */
function waitText(text: string): string {
  if (startsWithText(text, tr('Precisa de você')))
    return tr('Aguardando você: {0}', [text.includes(':') ? afterColon(text) : tr('responder no terminal')]);
  return startsWithText(text, tr('Interrompido por você')) ? tr('Interrompido pelo usuário') : text;
}

const buildWait: EntryBuilder = ({ activity, out }) => {
  out.push(systemEntry(activity, waitText(activity.text), 'warn'));
  return true;
};

const buildDone: EntryBuilder = ({ activity, ctx, out, seed }) => {
  const delivered = ctx.agent.kind === 'sub' && ctx.agent.title;
  out.push(
    assistantEntry(
      activity,
      delivered ? tr('Entrega: {0}. Resumo enviado ao agente principal.', [ctx.agent.title]) : pickBySeed(SUMMARIES, seed),
    ),
  );
  const took = /Concluiu em (.+)$/.exec(activity.text)?.[1];
  if (took) out.push(systemEntry(activity, tr('Turno concluído em {0}', [took]), 'info'));
  return true;
};

const buildError: EntryBuilder = ({ activity, out, detail }) => {
  out.push(systemEntry(activity, activity.text, 'error', detail));
  return true;
};

const buildCompact: EntryBuilder = ({ activity, out }) => {
  out.push(systemEntry(activity, tr('Conversa compactada automaticamente'), 'info'));
  return true;
};

/** How each kind of activity becomes entries; the kinds without a builder get the generic tool entry. */
export const KIND_BUILDERS: Partial<Record<Activity['kind'], EntryBuilder>> = {
  prompt: buildPrompt,
  think: buildThink,
  respond: buildRespond,
  read: buildRead,
  edit: buildEdit,
  write: buildWrite,
  search: buildSearch,
  run: buildCommand,
  test: buildCommand,
  git: buildCommand,
  web: buildWeb,
  plan: buildPlan,
  delegate: buildDelegate,
  wait: buildWait,
  done: buildDone,
  error: buildError,
  compact: buildCompact,
};
