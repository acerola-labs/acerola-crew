// Messages through the office (Claude Code 2.1.287+): takes to the session what you type in Crew (in the agent
// panel or in the terminal of the T key), as if you had typed it in the terminal.
//
// What it does, and `claude plugin validate` lists exactly what the module calls (the output is in .claude/plugins/README.md):
//
// 1. Every 2 s, only where the session draws (`$.session.surfaces()` empty = `claude -p`/SDK: nothing to do) or in a
//    session of the desktop app (CLAUDE_CODE_ENTRYPOINT=claude-desktop: SDK underneath, no surface off screen), it asks
//    the local Crew whether there are messages for it: POST http://127.0.0.1:<CREW_PORT or 4747>/api/mod/inbox with
//    {session, account}. The question also marks the session as present: it is what lights up, in the office, the
//    message box of this agent. Offline, or answering anything that is not 2xx (403 = messages turned off
//    in Crew; 404 = a version without the route), it asks every 30 s until it comes back.
// 2. Each message, in order, goes to the session through `$.prompt.submit({ text, asUser: true })`: the model reads it as
//    yours, without the "The crew-mensagens plugin sent a message" (the session log still names the plugin). The
//    text goes exactly as it arrived. `{drop}` (a hook refused) or an exception = failure, with the reason.
//    A message that starts with `/` is a slash command (`/compact`, `/model opus`): Claude Code refuses that text
//    in `$.prompt.submit`, so it goes through `$.command.run({ command, args })`, which runs the command as if you had
//    typed it (with the session busy, when it becomes free). A name the session does not know = failure.
//    With the session in the middle of a turn, Claude Code keeps the prompt (or the command) until it is free and the call
//    may take a while to return: the wait per message is at most 2 s. Past that, the message is in the session queue
//    and counts as delivered, and the following ones of the same round go right after, in order, without waiting. That way the round never
//    goes past a few seconds: the presence (10 s on the server) and the confirmation (30 s) do not expire because of a
//    busy session. The price: a hook that refuses the message after those 2 s does not reach the office.
// 3. A single POST /api/mod/inbox/ack with {session, results: [{id, ok, error?}]}. No messages, no ack.
// 4. The session's slash command list (`$.command.list()`: name, description and source of each) goes in the body of
//    the question of step 1, in `commands`, for the menu of the office message box. It is read again every minute
//    and only sent when it changed or when Crew asks for it (`needCommands` in the answer: it does not have it yet, or
//    restarted). If reading fails, the question goes on without the list.
//
// Why a separate plugin from the `crew` mod: that one only observes (plan usage, notice under the prompt,
// /crew) and never changes what the session does. This one acts: it types into the session on your behalf. Separate, it is possible to go without
// it (npm run mod:install -- --sem-mensagens) and the static analysis of each one stays short.
//
// Rules: no hook throws (a hook that throws is skipped, but whatever it left half done stays): each step has its own
// try/catch and failure = silence. One round at a time (a slow Crew does not pile up questions). No $.process,
// $.model, $.fs, reading of the conversation or tool decision; the network is only 127.0.0.1. The state lives in module variables:
// a hot reload starts over (a message fetched and not confirmed fails on the server in 30 s).
// Claude Code may load the plugin from a copy of its own folder: the path helpers are copies of the ones in
// .claude/plugins/crew/hooks, not imports.
//
// Claude Code static analysis: every call is written out in full ($.noun.method), the event name is
// always a string literal and `$` is only passed to functions declared at the top of this file.
import type { EngineInterface, HttpResponse, Register } from 'claude-code';
import { COMMANDS_EVERY, FETCH_TIMEOUT_MS, OFFLINE_POLL_MS, POLL_MS, SUBMIT_WAIT_MS } from './mensagens.config.ts';
import { ackBody, commandRows, inboxBody, parseCommand, parseInbox, reasonText, wantsCommands } from './inbox.util.ts';
import type { AckResult, CommandRow, InboxMessage, SlashCommand } from './inbox.util.ts';
import { accountIdOf, configDirOf, portOf } from './paths.util.ts';

export {
  COMMANDS_EVERY,
  DEFAULT_PORT,
  FETCH_TIMEOUT_MS,
  MAX_COMMANDS,
  MAX_DESCRIPTION,
  MAX_REASON,
  OFFLINE_POLL_MS,
  POLL_MS,
  SUBMIT_WAIT_MS,
} from './mensagens.config.ts';
export { ackBody, commandRows, inboxBody, parseCommand, parseInbox, reasonText, wantsCommands } from './inbox.util.ts';
export type { AckResult, CommandRow, InboxMessage, SlashCommand } from './inbox.util.ts';
export { accountIdOf, configDirOf, normalizePath, portOf } from './paths.util.ts';

/** The outcome of a `$.prompt.submit` or of a `$.command.run`. */
type Submitted = { ok: true } | { ok: false; error: string };

/** What the plugin reads from the session environment. */
interface ModEnv {
  /** Account id (the folder name, as the server calls it); absent without HOME (or USERPROFILE) and CLAUDE_CONFIG_DIR. */
  accountId?: string;
  port: number;
  /** Session of the Claude desktop app (CLAUDE_CODE_ENTRYPOINT=claude-desktop): it runs as SDK and only has a surface
   *  while it is on the app screen, but it is interactive and receives prompts anyway. */
  desktop: boolean;
}

// ---------------------------------------------------------------------------------------------
// Module state (gone on a hot reload) and what talks to Claude Code
// ---------------------------------------------------------------------------------------------

let env: ModEnv | undefined;
let timer: { cancel: () => void } | undefined;
let timerMs = 0;
/** One round at a time: a slow Crew or a busy session do not pile up rounds. */
let polling = false;
/** Slash command list: the last one read (and it as text, to compare), the last one Crew received,
 *  how many rounds are left before reading again and whether it asked for the list in the last answer. */
let commands: CommandRow[] | undefined;
let commandsKey = '';
let commandsSent = '';
let roundsToList = 0;
let commandsWanted = false;

/** The session environment, read once per load (each name written out in full, as the analysis requires). */
async function readEnv(engine: EngineInterface): Promise<ModEnv> {
  if (env) return env;
  // On Windows HOME only exists if someone sets it: USERPROFILE counts (the same order as the crew mod).
  const home = (await engine.env.get('HOME'))?.trim() || (await engine.env.get('USERPROFILE'))?.trim() || undefined;
  const configDir = configDirOf(await engine.env.get('CLAUDE_CONFIG_DIR'), home);
  const next: ModEnv = {
    port: portOf(await engine.env.get('CREW_PORT')),
    desktop: (await engine.env.get('CLAUDE_CODE_ENTRYPOINT'))?.trim() === 'claude-desktop',
  };
  const accountId = configDir ? accountIdOf(configDir) : undefined;
  if (accountId) next.accountId = accountId;
  env = next;
  return next;
}

/** Whatever `promise` resolves to within `waitMs`; past that, undefined (the promise goes on by itself). */
async function waitAtMost<T>(engine: EngineInterface, promise: Promise<T>, waitMs: number): Promise<T | undefined> {
  let wait: { cancel: () => void } | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    wait = engine.clock.after(waitMs, () => resolve(undefined));
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    wait?.cancel();
  }
}

/** POST of a JSON to the local Crew with a 2 s deadline: the answer, or undefined (offline, stuck). Never throws. */
async function postJson(engine: EngineInterface, port: number, path: string, body: string): Promise<HttpResponse | undefined> {
  try {
    const request = engine.http.fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      // Without the Content-Type, the server's guard refuses the POST (415).
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body,
    });
    return await waitAtMost(engine, request, FETCH_TIMEOUT_MS);
  } catch {
    return undefined;
  }
}

/**
 * The slash command list to send in this round: read again every COMMANDS_EVERY rounds, and returned only if it changed
 * since the last one Crew received or if Crew asked for it. Nothing to send (or the read failed) = undefined. Never throws.
 */
async function commandsToSend(engine: EngineInterface): Promise<CommandRow[] | undefined> {
  try {
    if (roundsToList <= 0 || !commands) {
      roundsToList = COMMANDS_EVERY;
      const list = await waitAtMost(engine, engine.command.list(), FETCH_TIMEOUT_MS);
      if (list) {
        commands = commandRows(list);
        commandsKey = JSON.stringify(commands);
      }
    } else roundsToList--;
  } catch {
    // without the list, the office box has no command menu; the messages go on
  }
  return commands && (commandsWanted || commandsKey !== commandsSent) ? commands : undefined;
}

/** A slash command in the session, as if you had typed it. Never throws. */
async function runCommand(engine: EngineInterface, slash: SlashCommand): Promise<Submitted> {
  try {
    await engine.command.run({ command: slash.command, args: slash.args });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: reasonText(err, 'a sessão não aceitou o comando') };
  }
}

/** One message to the session, as if you had typed it: a slash command or a prompt. Never throws. */
async function submitOne(engine: EngineInterface, text: string): Promise<Submitted> {
  const slash = parseCommand(text);
  if (slash) return runCommand(engine, slash);
  try {
    const submitted = await engine.prompt.submit({ text, asUser: true });
    if (typeof submitted?.drop === 'string')
      return { ok: false, error: reasonText(submitted.drop, 'um hook da sessão recusou a mensagem') };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: reasonText(err, 'a sessão não aceitou a mensagem') };
  }
}

/** Sends the messages to the session, in order, and returns the result of each one. Never throws. */
async function deliver(engine: EngineInterface, messages: readonly InboxMessage[]): Promise<AckResult[]> {
  const results: AckResult[] = [];
  /** A call went past the deadline: the session is busy and the following ones enter the queue behind it, without waiting. */
  let queued = false;
  for (const message of messages) {
    if (!message.text.trim()) {
      results.push({ id: message.id, ok: false, error: 'mensagem vazia' });
      continue;
    }
    const submitted = submitOne(engine, message.text);
    if (queued) {
      void submitted;
      results.push({ id: message.id, ok: true });
      continue;
    }
    const outcome = await waitAtMost(engine, submitted, SUBMIT_WAIT_MS);
    if (!outcome) {
      queued = true;
      results.push({ id: message.id, ok: true });
    } else results.push(outcome.ok ? { id: message.id, ok: true } : { id: message.id, ok: false, error: outcome.error });
  }
  return results;
}

/** (Re)schedules the rounds: 2 s with Crew up, 30 s when it is offline. */
function schedule(engine: EngineInterface, intervalMs: number): void {
  if (timer && timerMs === intervalMs) return;
  timer?.cancel();
  timerMs = intervalMs;
  timer = engine.clock.every(intervalMs, () => {
    void round(engine);
  });
}

/** One round: fetches this session's messages, sends each one and confirms. Never throws. */
async function round(engine: EngineInterface): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const modEnv = await readEnv(engine);
    const surfaces = await engine.session.surfaces();
    if (!surfaces.length && !modEnv.desktop) return;
    const session = await engine.session.id();
    const list = await commandsToSend(engine);
    const sentKey = commandsKey;
    const res = await postJson(engine, modEnv.port, '/api/mod/inbox', inboxBody(session, modEnv.accountId, list));
    const messages = res?.ok ? parseInbox(res.text) : undefined;
    if (!messages || !res) {
      schedule(engine, OFFLINE_POLL_MS);
      return;
    }
    schedule(engine, POLL_MS);
    if (list) commandsSent = sentKey;
    commandsWanted = wantsCommands(res.text);
    if (!messages.length) return;
    const results = await deliver(engine, messages);
    // If the confirmation fails, the server counts the messages as failed in 30 s ("the session did not confirm the delivery").
    await postJson(engine, modEnv.port, '/api/mod/inbox/ack', ackBody(session, results));
  } catch {
    // silence: the next round tries again
  } finally {
    polling = false;
  }
}

/** The module entry point: starts the rounds when the session starts. */
export const register: Register = (subscribe) => {
  subscribe('session.start', async (engine, event, next) => {
    try {
      schedule(engine, POLL_MS);
    } catch {
      // without the rounds, the session goes on as always
    }
    return next(event);
  });
};
