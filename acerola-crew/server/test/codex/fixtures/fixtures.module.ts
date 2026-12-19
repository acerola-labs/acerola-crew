// Constructors for SYNTHETIC Codex rollout lines (paginated and legacy formats) and for a temporary CODEX_HOME
// (sessions/AAAA/MM/DD/rollout-*.jsonl, archived_sessions/ and thread-writer-locks/), for tests. The formats follow
// the Codex 0.162 code (codex-rs/protocol); nothing here comes from real conversations.
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendLines, tempDir, writeLines } from '../../fixtures.module';

/** Synthetic thread id (a fake UUID v7). */
export function threadId(index: number): string {
  return `0199b0c0-0000-7000-8000-${String(index).padStart(12, '0')}`;
}

const isoTime = (time: number) => new Date(time).toISOString();

function line(type: string, payload: Record<string, unknown>, time: number): string {
  return JSON.stringify({ timestamp: isoTime(time), type, payload });
}

function item(thread: string, turn: string, entry: Record<string, unknown>, time: number): string {
  return line(
    'event_msg',
    { type: 'item_completed', thread_id: thread, turn_id: turn, item: entry, started_at_ms: time - 10, completed_at_ms: time },
    time,
  );
}

/** Options for RolloutFixtures.meta: the session_meta line that opens a rollout. */
export interface MetaOpts {
  at?: number;
  cwd?: string;
  /** null = no history_mode (legacy). */
  history?: 'paginated' | 'legacy' | null;
  source?: unknown;
  sessionId?: string;
  branch?: string;
  threadSource?: string;
}

/** Options for RolloutFixtures.rateLimits: the usage windows and plan of a token_count event. */
export interface RateLimitsOpts {
  /** null = no quota (rate_limit_reached_type). */
  primary?: { used: number; minutes?: number; resetsAt?: number } | null;
  secondary?: { used: number; minutes?: number; resetsAt?: number } | null;
  plan?: string;
  reached?: string;
}

/** Rollout lines. `thread` = thread id; `turn` = turn id. */
export const RolloutFixtures = {
  meta(thread: string, opts: MetaOpts = {}): string {
    const payload: Record<string, unknown> = {
      session_id: opts.sessionId ?? thread,
      id: thread,
      timestamp: isoTime(opts.at ?? Date.now()),
      cwd: opts.cwd ?? '/projetos/loja',
      originator: 'codex_cli_rs',
      cli_version: '0.162.0',
      source: opts.source ?? 'cli',
      model_provider: 'openai',
      base_instructions: { text: 'Instruções base sintéticas. '.repeat(40) },
      git: { branch: opts.branch ?? 'main', commit_hash: 'abc123' },
    };
    if (opts.history !== null) payload.history_mode = opts.history ?? 'paginated';
    if (opts.threadSource) payload.thread_source = opts.threadSource;
    return line('session_meta', payload, opts.at ?? Date.now());
  },
  turnContext(opts: { at?: number; cwd?: string; model?: string } = {}): string {
    return line(
      'turn_context',
      { cwd: opts.cwd ?? '/projetos/loja', model: opts.model ?? 'gpt-teste-codex', effort: 'medium', approval_policy: 'on-request' },
      opts.at ?? Date.now(),
    );
  },
  taskStarted(turn: string, time = Date.now(), trigger?: string): string {
    const payload: Record<string, unknown> = {
      type: 'task_started',
      turn_id: turn,
      started_at: Math.floor(time / 1000),
      model_context_window: 200_000,
    };
    if (trigger) payload.turn_attribution = { turn_trigger: trigger };
    return line('event_msg', payload, time);
  },
  taskComplete(turn: string, time = Date.now(), durationMs = 4_000): string {
    return line('event_msg', { type: 'task_complete', turn_id: turn, last_agent_message: 'pronto', duration_ms: durationMs }, time);
  },
  turnAborted(turn: string, time = Date.now(), reason = 'interrupted'): string {
    return line('event_msg', { type: 'turn_aborted', turn_id: turn, reason }, time);
  },
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  user(thread: string, turn: string, id: string, text: string, time = Date.now()): string {
    return item(thread, turn, { type: 'UserMessage', id, content: [{ type: 'text', text, text_elements: [] }] }, time);
  },
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  agent(thread: string, turn: string, id: string, text: string, time = Date.now(), phase = 'final_answer'): string {
    return item(thread, turn, { type: 'AgentMessage', id, content: [{ type: 'Text', text }], phase }, time);
  },
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  reasoning(thread: string, turn: string, id: string, summary: string[], time = Date.now()): string {
    return item(thread, turn, { type: 'Reasoning', id, summary_text: summary, raw_content: [] }, time);
  },
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  command(
    thread: string,
    turn: string,
    id: string,
    script: string,
    opts: { exit?: number; output?: string; status?: string; at?: number } = {},
  ): string {
    const exit = opts.exit ?? 0;
    return item(
      thread,
      turn,
      {
        type: 'CommandExecution',
        id,
        command: ['/bin/zsh', '-lc', script],
        cwd: 'file:///projetos/loja',
        parsed_cmd: [{ type: 'unknown', cmd: script }],
        source: 'agent',
        status: opts.status ?? (exit === 0 ? 'completed' : 'failed'),
        aggregated_output: opts.output ?? '',
        exit_code: exit,
        duration: { secs: 1, nanos: 0 },
      },
      opts.at ?? Date.now(),
    );
  },
  /** FileChange in the rollout format: a map {path: {type: add|delete|update, ...}}. */
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  fileChange(
    thread: string,
    turn: string,
    id: string,
    changes: Record<string, Record<string, unknown>>,
    opts: { status?: string; at?: number } = {},
  ): string {
    return item(thread, turn, { type: 'FileChange', id, changes, status: opts.status ?? 'completed' }, opts.at ?? Date.now());
  },
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  mcp(
    thread: string,
    turn: string,
    id: string,
    server: string,
    tool: string,
    args: Record<string, unknown>,
    opts: { result?: string; error?: string; at?: number } = {},
  ): string {
    const call: Record<string, unknown> = {
      type: 'McpToolCall',
      id,
      server,
      tool,
      arguments: args,
      status: opts.error ? 'failed' : 'completed',
    };
    if (opts.result !== undefined) call.result = { content: [{ type: 'text', text: opts.result }] };
    if (opts.error) call.error = { message: opts.error };
    return item(thread, turn, call, opts.at ?? Date.now());
  },
  tokens(opts: { input: number; cached?: number; output: number; reasoning?: number; at?: number; rateLimits?: RateLimitsOpts }): string {
    const usage = {
      input_tokens: opts.input,
      cached_input_tokens: opts.cached ?? 0,
      cache_write_input_tokens: 0,
      output_tokens: opts.output,
      reasoning_output_tokens: opts.reasoning ?? 0,
      total_tokens: opts.input + opts.output,
    };
    const payload: Record<string, unknown> = {
      type: 'token_count',
      info: { total_token_usage: usage, last_token_usage: usage, model_context_window: 200_000 },
    };
    if (opts.rateLimits) payload.rate_limits = RolloutFixtures.rateLimits(opts.rateLimits);
    return line('event_msg', payload, opts.at ?? Date.now());
  },
  rateLimits(opts: RateLimitsOpts): Record<string, unknown> {
    const win = (windowOpts: RateLimitsOpts['primary'], minutes: number) =>
      windowOpts
        ? { used_percent: windowOpts.used, window_minutes: windowOpts.minutes ?? minutes, resets_at: windowOpts.resetsAt ?? 2_000_000_000 }
        : null;
    return {
      limit_id: 'codex',
      limit_name: null,
      primary: opts.primary === undefined ? win({ used: 12.5 }, 300) : win(opts.primary, 300),
      secondary: opts.secondary === undefined ? win({ used: 40 }, 10080) : win(opts.secondary, 10080),
      credits: { has_credits: false, unlimited: false, balance: null },
      plan_type: opts.plan ?? 'plus',
      rate_limit_reached_type: opts.reached ?? null,
    };
  },
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  functionCall(callId: string, name: string, args: Record<string, unknown>, time = Date.now(), namespace?: string): string {
    const payload: Record<string, unknown> = { type: 'function_call', name, arguments: JSON.stringify(args), call_id: callId };
    if (namespace) payload.namespace = namespace;
    return line('response_item', payload, time);
  },
  customToolCall(callId: string, name: string, input: string, time = Date.now()): string {
    return line('response_item', { type: 'custom_tool_call', name, input, call_id: callId, status: 'completed' }, time);
  },
  functionOutput(callId: string, output: string, time = Date.now()): string {
    return line('response_item', { type: 'function_call_output', call_id: callId, output }, time);
  },
  /** Context message (developer/user/assistant) sent to the model: it is not the conversation. */
  message(role: string, text: string, time = Date.now()): string {
    return line(
      'response_item',
      { type: 'message', role, content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text }] },
      time,
    );
  },
  /**
   * Reply delivered in the app's code mode: response_item message/assistant with the marker in `metadata` (on
   * "incomplete", the cut text comes in the marker itself). `callId` = the user_messaging.send_message call.
   */
  delivered(callId: string, text: string, time = Date.now(), complete = true): string {
    return JSON.stringify({
      timestamp: isoTime(time),
      type: 'response_item',
      payload: {
        type: 'message',
        id: callId,
        role: 'assistant',
        content: [{ type: 'output_text', text: complete ? text : 'The content of a confirmed assistant message is unavailable.' }],
      },
      metadata: {
        delivered_assistant_message: complete ? 'codex:code-mode-delivery:v1:complete' : `codex:code-mode-delivery:v1:incomplete:${text}`,
        user_input_order: 3,
      },
    });
  },
  // ---- legacy
  legacyUser(text: string, time = Date.now()): string {
    return line('event_msg', { type: 'user_message', message: text, images: null }, time);
  },
  legacyAgent(text: string, time = Date.now()): string {
    return line('event_msg', { type: 'agent_message', message: text }, time);
  },
  legacyReasoning(text: string, time = Date.now()): string {
    return line('event_msg', { type: 'agent_reasoning', text }, time);
  },
};

/** session_meta.source of a subagent (thread_spawn) and of internal threads, as Codex writes it. */
export const SOURCES = {
  sub: (parent: string, role = 'explorer') => ({
    subagent: { thread_spawn: { parent_thread_id: parent, depth: 1, agent_nickname: 'Kepler', agent_role: role } },
  }),
  guardian: () => ({ subagent: { other: 'guardian' } }),
  internal: () => ({ internal: 'guardian' }),
  review: () => ({ subagent: 'review' }),
};

/** A temporary CODEX_HOME (deleted with `cleanup`). */
export function codexHome(name = '.codex') {
  const tmp = tempDir('crew-codex-');
  const dir = join(tmp.dir, name);
  mkdirSync(join(dir, 'sessions'), { recursive: true });
  mkdirSync(join(dir, 'thread-writer-locks'), { recursive: true });
  const ctx = {
    home: tmp.dir,
    dir,
    cleanup: tmp.cleanup,
    /** Writes the rollout of a thread (sessions/AAAA/MM/DD by default; `archived` in archived_sessions/). */
    rollout(thread: string, lines: string[], opts: { date?: string; archived?: boolean; mtime?: number } = {}): string {
      const date = opts.date ?? '2026/10/09';
      const base = opts.archived ? join(dir, 'archived_sessions') : join(dir, 'sessions', ...date.split('/'));
      const path = join(base, `rollout-${date.replace(/\//g, '-')}T09-00-00-${thread}.jsonl`);
      writeLines(path, lines);
      if (opts.mtime !== undefined) utimesSync(path, opts.mtime / 1000, opts.mtime / 1000);
      return path;
    },
    append(path: string, lines: string[]): void {
      appendLines(path, lines);
    },
    /** Creates the thread's lock; `createdAt` (epoch ms) moves the mtime back (Codex never writes to the lock). */
    lock(thread: string, createdAt?: number): string {
      const path = join(dir, 'thread-writer-locks', `${thread}.lock`);
      writeFileSync(path, '');
      if (createdAt !== undefined) utimesSync(path, createdAt / 1000, createdAt / 1000);
      return path;
    },
    unlock(thread: string): void {
      rmSync(join(dir, 'thread-writer-locks', `${thread}.lock`), { force: true });
    },
    touch(path: string, time: number): void {
      utimesSync(path, time / 1000, time / 1000);
    },
  };
  return ctx;
}
