// Crew mod (Claude Code 2.1.287+): connects each session to the office without reading the conversation.
//
// It does three small things, and `claude plugin validate` lists exactly what the module calls (the output
// is in .claude/plugins/README.md):
//
// 1. Plan usage: on `session.start` and on every `session.measure`
//    (after each turn and when a limit moves a whole point) it writes
//    <CREW_USAGE_DIR or ~/.crew/usage>/<account>.json with `"source": "mod"`
//    ({accountId, configDir, fetchedAt, five_hour, seven_day}, `resets_at` in seconds) plus
//    `source: "mod"`. The server reads these files in server/accounts/statusline.ts.
// 2. A line under the prompt when ANOTHER session needs you: every 5 s it asks the local Crew
//    (GET /api/mod/summary, which already drops this session and its subagents from the list). When offline, the
//    line disappears and the questions drop to every 30 s until it comes back. Only where the session draws
//    (`$.session.surfaces()` empty = `claude -p`/SDK: nothing to show, nothing to ask).
// 3. /crew: a summary of the office, answered by the mod itself (it does not call the model and spends no usage).
//
// Rules: no hook throws (a hook that throws is skipped, but whatever it left half done stays): each
// step has its own try/catch and failure = silence. No $.process, $.model, $.prompt, tool decision or
// reading of the conversation; the network is only 127.0.0.1. The state lives in module variables: a
// hot reload starts over, which here costs at most one extra rewrite of the usage file.
//
// Claude Code static analysis: every call is written out in full ($.noun.method), the event name is
// always a string literal and `$` is only passed to functions declared at the top of this file.
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code';
import { DEFAULT_PORT, FETCH_TIMEOUT_MS, MAX_NAMES, MIN_REWRITE_MS, OFFLINE_POLL_MS, POLL_MS } from './crew.config.ts';
import { setLanguage, tr } from './i18n';
import { accountIdOf, configDirOf, portOf, usageDirOf } from './paths.util.ts';
import { parseSummary, type Asked, type Summary, type WaitingAgent } from './summary.util.ts';
import { usageRecord } from './usage.util.ts';

export { DEFAULT_PORT, FETCH_TIMEOUT_MS, MIN_REWRITE_MS, OFFLINE_POLL_MS, POLL_MS } from './crew.config.ts';
export { accountIdOf, configDirOf, normalizePath, portOf, usageDirOf } from './paths.util.ts';
export { parseSummary, type Asked, type Summary, type WaitingAgent } from './summary.util.ts';
export { usageRecord, windowOf, type UsageRecord, type UsageWindow } from './usage.util.ts';

/** What the mod reads from the session environment. */
interface ModEnv {
  /** The account config dir and its id (basename), as the tap computes them; absent without HOME (or USERPROFILE) and CLAUDE_CONFIG_DIR. */
  configDir?: string;
  accountId?: string;
  /** Usage folder; absent without HOME (or USERPROFILE) and CREW_USAGE_DIR. */
  usageDir?: string;
  port: number;
}

// ---------------------------------------------------------------------------------------------
// Texts (tested in tests/crew.test.ts)
// ---------------------------------------------------------------------------------------------

/** The line under the prompt: undefined when nobody (besides this session) needs you. */
export function statusText(waiting: readonly WaitingAgent[]): string | undefined {
  const first = waiting[0];
  if (!first) return undefined;
  if (waiting.length === 1) return tr('🏢 {0} precisa de você em {1}', [first.name, first.room]);
  const shown = waiting.slice(0, MAX_NAMES).map((agent) => `${agent.name} (${agent.room})`);
  const rest = waiting.length - shown.length;
  return tr('🏢 {0} precisam de você: {1}{2}', [waiting.length, shown.join(', '), rest > 0 ? tr(' e mais {0}', [rest]) : '']);
}

/** How many agents are waiting, in words. */
function waitingCountText(count: number): string {
  if (count === 0) return tr('ninguém precisa de você');
  return count === 1 ? tr('1 precisa de você') : tr('{0} precisam de você', [count]);
}

/** The answer of /crew with Crew up. */
export function summaryText(summary: Summary, url: string): string {
  const agents = summary.agents === 1 ? tr('1 agente') : tr('{0} agentes', [summary.agents]);
  const waiting = waitingCountText(summary.waiting.length);
  const lines = [tr('Crew {0} em {1}', [summary.version, url]), tr('{0} · {1} trabalhando · {2}', [agents, summary.working, waiting])];
  for (const agent of summary.waiting) {
    lines.push(
      `✋ ${agent.name} (${agent.room}): ${agent.waitingFor}${agent.answerable ? tr(' · dá para responder pelo escritório') : ''}`,
    );
  }
  return lines.join('\n');
}

/** The answer of /crew when Crew did not respond. */
export function offlineText(url: string): string {
  return tr('O Crew não respondeu em {0}. Para subir: npm run docker:up na pasta do Crew.', [url]);
}

/** The answer of /crew when Crew is a version without the mod route. */
export function outdatedText(url: string): string {
  return tr('O Crew em {0} está numa versão sem a rota do mod. Para atualizar: git pull e npm run docker:up na pasta do Crew.', [url]);
}

// ---------------------------------------------------------------------------------------------
// Module state (gone on a hot reload) and what talks to Claude Code
// ---------------------------------------------------------------------------------------------

let env: ModEnv | undefined;
/** Last write of the usage file (key = file + values), so the same thing is not rewritten within 10 s. */
let lastWrite: { key: string; at: number } | undefined;
/** Text of the status line; null = we have not touched it in this load yet (the first call always goes through). */
let lastStatus: string | undefined | null = null;
let timer: { cancel: () => void } | undefined;
let timerMs = 0;
/** One question at a time: a slow Crew does not pile up questions. */
let polling = false;

/** The session environment, read once per load (each name written out in full, as the analysis requires). */
async function readEnv(engine: EngineInterface): Promise<ModEnv> {
  if (env) return env;
  setLanguage(await engine.env.get('CREW_LANG'));
  // On Windows HOME only exists if someone sets it: USERPROFILE counts (the same order as the server, HOME and then homedir()).
  const home = (await engine.env.get('HOME'))?.trim() || (await engine.env.get('USERPROFILE'))?.trim() || undefined;
  const configDir = configDirOf(await engine.env.get('CLAUDE_CONFIG_DIR'), home);
  const next: ModEnv = {
    port: portOf(await engine.env.get('CREW_PORT')),
    usageDir: usageDirOf(await engine.env.get('CREW_USAGE_DIR'), home),
  };
  if (configDir) {
    next.configDir = configDir;
    const accountId = accountIdOf(configDir);
    if (accountId) next.accountId = accountId;
  }
  env = next;
  return next;
}

/** Writes this account's usage (if there are windows and something changed or the interval passed). May throw: the caller swallows it. */
async function writeUsage(engine: EngineInterface, rateLimits: readonly SessionRateLimit[]): Promise<void> {
  if (!rateLimits.length) return;
  const modEnv = await readEnv(engine);
  if (!modEnv.configDir || !modEnv.usageDir) return;
  const now = await engine.clock.now();
  const record = usageRecord(rateLimits, modEnv.configDir, now);
  if (!record) return;
  const file = `${modEnv.usageDir}/${record.accountId}.json`;
  const key = JSON.stringify([file, record.configDir, record.five_hour, record.seven_day]);
  if (lastWrite && lastWrite.key === key && now - lastWrite.at >= 0 && now - lastWrite.at < MIN_REWRITE_MS) return;
  // $.fs.write creates the folder if it is missing and is NOT atomic: the server's reader ignores a half
  // read and keeps the last good record (server/accounts/statusline.ts).
  await engine.fs.write(file, `${JSON.stringify(record)}\n`);
  lastWrite = { key, at: now };
}

/** GET /api/mod/summary with a 2 s deadline; never throws. */
async function askCrew(engine: EngineInterface, port: number, query: string): Promise<Asked> {
  let wait: { cancel: () => void } | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    wait = engine.clock.after(FETCH_TIMEOUT_MS, () => resolve(undefined));
  });
  try {
    const res = await Promise.race([
      engine.http.fetch(`http://127.0.0.1:${port}/api/mod/summary${query}`, { headers: { accept: 'application/json' } }),
      timeout,
    ]);
    if (!res) return { kind: 'offline' };
    // A JSON 404 = a Crew from before the mod (unknown route); any other 404 = it is not Crew.
    if (res.status === 404 && res.text.includes('rota desconhecida')) return { kind: 'outdated' };
    const summary = res.ok ? parseSummary(res.text) : undefined;
    return summary ? { kind: 'ok', summary } : { kind: 'offline' };
  } catch {
    return { kind: 'offline' };
  } finally {
    wait?.cancel();
  }
}

/** Changes the status line only when the text changes. */
function setStatus(engine: EngineInterface, text: string | undefined): void {
  if (text === lastStatus) return;
  lastStatus = text;
  engine.ui.status(text);
}

/** (Re)schedules the questions: 5 s with Crew up, 30 s when it is offline. */
function schedule(engine: EngineInterface, intervalMs: number): void {
  if (timer && timerMs === intervalMs) return;
  timer?.cancel();
  timerMs = intervalMs;
  timer = engine.clock.every(intervalMs, () => {
    void poll(engine);
  });
}

/** One round of the notice under the prompt. Never throws. */
async function poll(engine: EngineInterface): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const surfaces = await engine.session.surfaces();
    if (!surfaces.length) {
      setStatus(engine, undefined);
      return;
    }
    const modEnv = await readEnv(engine);
    const params = new URLSearchParams();
    if (modEnv.accountId) params.set('account', modEnv.accountId);
    params.set('session', await engine.session.id());
    const asked = await askCrew(engine, modEnv.port, `?${params.toString()}`);
    if (asked.kind !== 'ok') {
      setStatus(engine, undefined);
      schedule(engine, OFFLINE_POLL_MS);
      return;
    }
    schedule(engine, POLL_MS);
    setStatus(engine, statusText(asked.summary.waiting));
  } catch {
    // silence: the next round tries again
  } finally {
    polling = false;
  }
}

/** The text of /crew: the whole office (without filtering this session, so the numbers match the screen). */
async function crewText(engine: EngineInterface): Promise<string> {
  const modEnv = await readEnv(engine);
  const url = `http://localhost:${modEnv.port}`;
  const asked = await askCrew(engine, modEnv.port, '');
  if (asked.kind === 'outdated') return outdatedText(url);
  if (asked.kind === 'offline') return offlineText(url);
  return summaryText(asked.summary, url);
}

/** The definition of the /crew command (the description is translated when the session starts, after the language is read). */
function crewCommand(): { name: string; description: string } {
  return { name: 'crew', description: tr('Resumo do Crew: quantos agentes, quem trabalha e quem precisa de você') };
}

/**
 * The module entry point: registers the session hooks and the /crew command.
 * `session.measure` fires after each turn and when a limit moves a point; its event carries the same numbers as
 * `$.session.usage()` at that instant, so there is no reason to ask again.
 */
export const register: Register = (subscribe) => {
  subscribe('session.start', async (engine, event, next) => {
    try {
      await readEnv(engine);
      await engine.command.register(crewCommand());
    } catch {
      // without the command, the rest goes on
    }
    try {
      const usage = await engine.session.usage();
      await writeUsage(engine, usage.rateLimits);
    } catch {
      // failing to write = silence (Crew keeps the last number it had)
    }
    try {
      schedule(engine, POLL_MS);
    } catch {
      // without the notice under the prompt, the rest goes on
    }
    return next(event);
  });

  subscribe('session.measure', async (engine, event, next) => {
    try {
      await writeUsage(engine, event.rateLimits);
    } catch {
      // failing to write = silence
    }
    return next(event);
  });

  subscribe('command.run', { command: 'crew' }, async (engine) => {
    try {
      return { text: await crewText(engine) };
    } catch {
      return { text: offlineText(`http://localhost:${env?.port ?? DEFAULT_PORT}`) };
    }
  });
};
