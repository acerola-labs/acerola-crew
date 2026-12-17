/// <reference types="node" />
// Regression net for the Codex rollout line parser. A large corpus of synthetic lines (paginated, legacy, subagent,
// malformed) is fed to parseRolloutLine, and every result plus the final state is serialized and compared with
// rollout.golden.json. A refactor of the parser must leave the file untouched. To regenerate on PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run server/sources/codex/rollout/rollout.golden.test.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createCodexState, metaFromLine, parseRolloutLine, type CodexState } from './rollout.util';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'rollout.golden.json');
const BASE = Date.parse('2026-10-09T12:00:00Z');
const THREAD = '0199b0c0-0000-7000-8000-000000000001';
const PARENT = '0199b0c0-0000-7000-8000-000000000007';
const CHILD = '0199b0c0-0000-7000-8000-000000000002';

let clock = 0;
/** A line with a deterministic, increasing timestamp (`gap` seconds after the previous one). */
function line(type: string, payload: unknown, extra: Record<string, unknown> = {}, gap = 1): string {
  clock += gap * 1000;
  return JSON.stringify({ timestamp: new Date(BASE + clock).toISOString(), type, payload, ...extra });
}
const ev = (payload: Record<string, unknown>, extra: Record<string, unknown> = {}, gap = 1) => line('event_msg', payload, extra, gap);
const done = (entry: Record<string, unknown>, extra: Record<string, unknown> = {}, gap = 1) =>
  ev({ type: 'item_completed', thread_id: THREAD, turn_id: 't1', item: entry }, extra, gap);
const resp = (payload: Record<string, unknown>, extra: Record<string, unknown> = {}, gap = 1) => line('response_item', payload, extra, gap);
const call = (callId: string, name: string, args: unknown, namespace?: string) =>
  resp({ type: 'function_call', name, arguments: typeof args === 'string' ? args : JSON.stringify(args), call_id: callId, namespace });
const meta = (extra: Record<string, unknown> = {}, id = THREAD) =>
  line('session_meta', {
    id,
    session_id: id,
    timestamp: new Date(BASE).toISOString(),
    cwd: '/projects/shop',
    cli_version: '0.162.0',
    source: 'cli',
    git: { branch: 'main' },
    history_mode: 'paginated',
    ...extra,
  });

const SEC = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF';
const RATE = {
  limit_id: 'codex',
  primary: { used_percent: 12.5, window_minutes: 300, resets_at: 2_000_000_000 },
  secondary: { used_percent: 40, window_minutes: 10080, resets_at: 2_000_000_000 },
  plan_type: 'plus',
};

function paginatedCorpus(): string[] {
  return [
    meta(),
    line('turn_context', { model: 'gpt-test' }),
    line('turn_context', { model: 'gpt-test' }),
    line('turn_context', {}),
    ev({ type: 'thread_settings_applied', thread_settings: { model: 'gpt-other' } }),
    ev({ type: 'thread_settings_applied' }),
    ev({ type: 'task_started', turn_id: 't1' }),
    resp({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'secret' }] }),
    done({ type: 'UserMessage', id: 'u0', content: [{ type: 'text', text: '<environment_context>x</environment_context>' }] }),
    done({ type: 'UserMessage', id: 'u00', content: [{ type: 'image', url: 'x' }] }),
    done({ type: 'UserMessage', id: 'u1', content: [{ type: 'text', text: `Fix the broken test ${SEC}` }, { type: 'local_image' }] }),
    done({ type: 'UserMessage', id: 'u2', content: 'second prompt' }),
    done({ type: 'Reasoning', id: 'r1' }),
    done({ type: 'Reasoning', id: 'r2' }, {}, 5),
    done({ type: 'Reasoning', id: 'r3' }, {}, 40),
    done({ type: 'AgentMessage', id: 'a1', content: [{ type: 'Text', text: 'Fixed it.' }] }),
    done({ type: 'AgentMessage', id: 'a2', content: [{ type: 'Text', text: '   ' }] }),
    done({ type: 'AgentMessage', id: 'a3', content: 'plain' }),
    done({
      type: 'CommandExecution',
      id: 'c1',
      command: ['/bin/zsh', '-lc', 'npm test'],
      parsed_cmd: [{ type: 'unknown', cmd: 'npm test' }],
      exit_code: 0,
      status: 'completed',
      aggregated_output: 'ok',
    }),
    done({
      type: 'CommandExecution',
      id: 'c2',
      command: 'git push origin main',
      exit_code: 1,
      status: 'failed',
      aggregated_output: 'To github.com:o/r.git\n ! [rejected] main -> main\n',
    }),
    done({
      type: 'CommandExecution',
      id: 'c3',
      command: 'git push',
      exit_code: 0,
      status: 'completed',
      aggregated_output: 'To github.com:o/r.git\n   abc1234..def5678  main -> main\n',
    }),
    done({ type: 'CommandExecution', id: 'c4', command: 'rm -rf build', status: 'declined' }),
    done({ type: 'CommandExecution', id: 'c5', command: ['bash', '-c', 'ls -la'], exit_code: 2, aggregated_output: '' }),
    done({
      type: 'CommandExecution',
      id: 'c6',
      command: 'cat a.txt',
      parsed_cmd: [{ type: 'read', name: 'a.txt', cmd: 'cat a.txt' }],
      exit_code: 0,
    }),
    done({
      type: 'CommandExecution',
      id: 'c7',
      command: 'rg foo',
      parsed_cmd: [{ type: 'search', query: 'foo', cmd: 'rg foo' }],
      exit_code: 0,
    }),
    done({ type: 'CommandExecution', id: 'c8', command: 'ls', parsed_cmd: [{ type: 'list_files', cmd: 'ls' }], exit_code: 0 }),
    done({ type: 'CommandExecution', command: 'echo no id', exit_code: 0 }),
    done({ type: 'CommandExecution', id: 'c9', command: '', exit_code: 3, aggregated_output: '\n\nboom happened\nmore' }),
    done({
      type: 'FileChange',
      id: 'f1',
      changes: { '/p/src/app.ts': { type: 'update', unified_diff: '@@\n' }, '/p/src/new.ts': { type: 'add', content: 'x' } },
      status: 'completed',
    }),
    done({ type: 'FileChange', id: 'f2', changes: [], status: 'failed' }),
    done({ type: 'FileChange', id: 'f3', changes: [{ path: '/p/a.ts', kind: 'update', move_path: '/p/b.ts' }], status: 'declined' }),
    done({ type: 'FileChange', changes: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`/p/f${i}.ts`, { type: 'add' }])) }),
    done({ type: 'FileChange', id: 'f4' }),
    done({
      type: 'McpToolCall',
      id: 'm1',
      server: 'github',
      tool: 'create_pull_request',
      arguments: { owner: 'o', repo: 'r', title: 'x' },
      result: { content: [{ type: 'text', text: '{"number": 7, "html_url": "https://github.com/o/r/pull/7"}' }] },
      status: 'completed',
    }),
    done({
      type: 'McpToolCall',
      id: 'm2',
      server: 'github',
      tool: 'create_issue',
      arguments: '{"owner":"o","repo":"r","title":"t"}',
      error: { message: 'bad things\nsecond' },
      status: 'failed',
    }),
    done({
      type: 'McpToolCall',
      id: 'm3',
      server: 'fs',
      tool: 'read',
      arguments: { path: '/x' },
      result: { isError: true, content: [{ type: 'text', text: 'denied' }] },
    }),
    done({ type: 'McpToolCall', id: 'm4', server: 'fs', tool: 'read', arguments: { path: '/x' }, result: { is_error: true } }),
    done({ type: 'McpToolCall', id: 'm5', server: 'fs', tool: 'read', status: 'failed' }),
    done({ type: 'McpToolCall', server: 'codex_apps', tool: 'user_messaging_send_message', arguments: { text: 'Found the bug' } }),
    done({ type: 'McpToolCall' }),
    done({ type: 'WebSearch', id: 'w1', query: `how to fix ${SEC}` }),
    done({ type: 'ImageView', id: 'i1', path: 'file:///projects/shop/shot.png' }),
    done({ type: 'ImageView', id: 'i2' }),
    done({ type: 'ContextCompaction', id: 'cc1' }),
    done({ type: 'CollabAgentToolCall', id: 'co1', tool: 'spawn_agent', prompt: 'Review the tests', receiver_thread_ids: [CHILD] }),
    done({ type: 'CollabAgentToolCall', id: 'co2', tool: 'spawn_agent', prompt: '', receiver_thread_ids: ['not-a-thread'] }),
    done({ type: 'CollabAgentToolCall', id: 'co3', tool: 'send_message', prompt: 'hello child' }),
    done({ type: 'CollabAgentToolCall', id: 'co4' }),
    done({ type: 'SubAgentActivity', id: 's1', kind: 'started', agent_path: '/root/review_tests', agent_thread_id: CHILD }),
    done({ type: 'SubAgentActivity', id: 's1', kind: 'started', agent_path: '/root/review_tests' }),
    done({ type: 'SubAgentActivity', id: 's2', kind: 'completed', agent_path: '/root/x' }),
    done({ type: 'SubAgentActivity', kind: 'started', agent_path: '/root' }),
    done({ type: 'Extension', id: 'x1', kind: 'web.search', action: { type: 'search', query: 'cats' }, query: 'cats' }),
    done({ type: 'Extension', id: 'x2', kind: 'clock.sleep', durationMs: 2000 }),
    done({ type: 'Extension', id: 'x3', kind: 'image_gen.generate', revisedPrompt: `a red apple ${SEC}` }),
    done({ type: 'Extension', id: 'x4', kind: 'image_gen' }),
    done({ type: 'Extension', id: 'x5', kind: 'other.thing' }),
    done({ type: 'Extension', id: 'x6' }),
    done({ type: 'Plan', id: 'p1' }),
    done({ type: 'DynamicToolCall', id: 'd1', tool: 'lookup', namespace: 'mcp__github__', arguments: { q: 1 } }),
    done({ type: 'DynamicToolCall', id: 'd2' }),
    done({ type: 'Surprise', id: 'z' }),
    done(undefined as never),
    ev({ type: 'item_completed', item: 'text' }),
    ev({ type: 'token_count', info: { total_token_usage: { input_tokens: 1000, output_tokens: 50 } } }),
    ev({ type: 'token_count', info: { total_token_usage: { input_tokens: 1000, output_tokens: 50 } } }),
    ev({ type: 'token_count', info: { total_token_usage: { input_tokens: 3000, output_tokens: 120 } }, rate_limits: RATE }),
    ev({ type: 'token_count', info: {}, rate_limits: { ...RATE, plan_type: 'pro', primary: null } }),
    ev({ type: 'token_count', rate_limits: { limit_id: 'other', primary: RATE.primary } }),
    ev({ type: 'token_count', rate_limits: { primary: null, secondary: null } }),
    ev({ type: 'token_count', rate_limits: 'nope' }),
    ev({ type: 'token_count' }),
    ev({ type: 'user_message', message: 'legacy dup' }),
    ev({ type: 'agent_message', message: 'legacy dup' }),
    ev({ type: 'agent_reasoning' }),
    ev({ type: 'exec_command_end', call_id: 'le', command: ['ls'], exit_code: 0 }),
    ev({ type: 'patch_apply_end', call_id: 'lp', changes: {} }),
    ev({ type: 'mcp_tool_call_end', call_id: 'lm', invocation: { server: 's', tool: 't' } }),
    ev({ type: 'context_compacted' }),
    line('compacted', { replacement_history: [] }),
    ev({ type: 'task_complete', turn_id: 't1', duration_ms: 6000 }),
    ev({ type: 'task_complete', turn_id: 't2', duration_ms: 8000, error: { message: 'usage limit reached\nretry later' } }),
    ev({ type: 'turn_complete' }),
    ev({ type: 'task_started' }),
    ev({ type: 'turn_started', turn_id: 't3' }),
    ev({ type: 'turn_aborted', turn_id: 't3', reason: 'interrupted' }),
    ev({ type: 'turn_aborted', turn_id: 't3', reason: 'replaced' }),
    ev({ type: 'turn_aborted' }),
    ev({ type: 'whatever' }),
    ev({ nothing: true }),
    line('unknown_type', { a: 1 }),
  ];
}

function legacyCorpus(): string[] {
  return [
    meta({ history_mode: undefined }),
    line('turn_context', { model: 'gpt-old' }),
    ev({ type: 'task_started' }),
    ev({ type: 'user_message', message: 'List the files', images: null }),
    ev({ type: 'user_message', message: '', images: [1, 2] }),
    ev({ type: 'user_message', message: '   ' }),
    ev({ type: 'agent_reasoning', text: 'thinking' }),
    ev({ type: 'agent_reasoning', text: 'thinking more' }, {}, 40),
    call('c1', 'shell', { command: ['bash', '-lc', 'ls -la'] }),
    resp({ type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ output: 'err', metadata: { exit_code: 2 } }) }),
    call('c2', 'exec_command', { cmd: 'npm run build' }),
    resp({ type: 'function_call_output', call_id: 'c2', output: 'Exit code: 3\nWall time: 1s\nOutput:\nfail' }),
    call('c3', 'shell_command', { command: 'pwd' }),
    resp({ type: 'function_call_output', call_id: 'c3', output: { content: [{ text: 'ok' }] } }),
    call('c4', 'container.exec', { command: ['x'] }),
    resp({ type: 'function_call_output', call_id: 'c4', output: [{ text: 'Exit code: 1' }] }),
    resp({ type: 'function_call_output', call_id: 'unknown', output: 'x' }),
    resp({ type: 'function_call_output', output: 'x' }),
    call('c5', 'weird_tool', { a: 1 }),
    resp({ type: 'function_call_output', call_id: 'c5', output: 'Exit code: 9' }),
    resp({ type: 'local_shell_call', call_id: 'ls1', action: { command: ['bash', '-c', 'git status'] } }),
    resp({ type: 'function_call_output', call_id: 'ls1', output: JSON.stringify({ output: 'bad', metadata: { exit_code: 1 } }) }),
    resp({ type: 'local_shell_call', id: 'ls2' }),
    resp({ type: 'custom_tool_call', name: 'exec', input: 'await tools.exec_command({cmd: "ls"})', call_id: 'ct1' }),
    resp({ type: 'custom_tool_call_output', call_id: 'ct1', output: 'done' }),
    resp({
      type: 'custom_tool_call',
      name: 'exec',
      input: 'tools.update_plan({plan: [{step: "Read", status: "completed"}, {step: "Fix", status: "in_progress"}]})',
      call_id: 'ct2',
    }),
    call('p1', 'update_plan', {
      plan: [
        { step: 'A', status: 'pending' },
        { step: 'B', status: 'completed' },
      ],
    }),
    call('p2', 'update_plan', { plan: [] }),
    resp({ type: 'web_search_call', action: { type: 'search', query: 'dogs' } }),
    resp({ type: 'web_search_call' }),
    ev({
      type: 'exec_command_end',
      call_id: 'e1',
      command: ['npm', 'test'],
      parsed_cmd: [{ type: 'unknown', cmd: 'npm test' }],
      exit_code: 1,
      aggregated_output: 'fail line\nx',
      status: 'failed',
    }),
    ev({ type: 'exec_command_end', call_id: 'e2', command: 'ls', formatted_output: 'fmt', exit_code: 0 }),
    ev({ type: 'exec_command_end', call_id: 'e3', command: 'ls', stdout: 'out', exit_code: 4 }),
    ev({ type: 'exec_command_end' }),
    ev({ type: 'patch_apply_end', call_id: 'pa1', changes: { '/a/b.ts': { type: 'update' } }, success: false }),
    ev({ type: 'patch_apply_end', call_id: 'pa2', changes: { '/a/c.ts': { type: 'add' } }, status: 'declined' }),
    ev({ type: 'patch_apply_end', call_id: 'pa3', changes: {}, status: 'failed', success: true }),
    ev({
      type: 'mcp_tool_call_end',
      call_id: 'mc1',
      invocation: { server: 'github', tool: 'create_pull_request', arguments: { owner: 'o', repo: 'r' } },
      result: { content: [{ type: 'text', text: '{"number": 3}' }] },
    }),
    ev({ type: 'mcp_tool_call_end', call_id: 'mc2', result: { isError: true } }),
    ev({ type: 'context_compacted' }),
    ev({ type: 'agent_message', message: 'Done, listed.' }),
    ev({ type: 'agent_message', message: '' }),
    ev({ type: 'task_complete', turn_id: 't1', duration_ms: 3000 }),
    line('compacted', {}),
    line('session_meta', { id: THREAD, history_mode: 'paginated' }),
    done({ type: 'UserMessage', id: 'late', content: 'ignored? no, session_meta repeats are skipped' }),
  ];
}

function questionsCorpus(): string[] {
  return [
    meta(),
    ev({ type: 'task_started', turn_id: 'q1' }),
    call('ask1', 'request_user_input', { questions: [{ question: 'Which bank?' }, { question: 'Delete dist?' }, 7, {}] }),
    resp({ type: 'function_call_output', call_id: 'ask1', output: 'answers' }),
    resp({ type: 'function_call_output', call_id: 'ask1', output: 'again' }),
    call('ask2', 'request_user_input', { questions: [] }),
    resp({ type: 'function_call_output', call_id: 'ask2', output: 'x' }),
    call('ask3', 'request_user_input', { questions: [{ question: 'Left open?' }] }),
    ev({ type: 'task_complete', turn_id: 'q1', duration_ms: 1000 }),
    ev({ type: 'task_started', turn_id: 'q2' }),
    call('ask4', 'request_user_input', { questions: [{ question: 'Another?' }] }),
    ev({ type: 'task_started', turn_id: 'q3' }),
    call('ask5', 'request_user_input', { questions: [{ question: 'Aborted?' }] }),
    ev({ type: 'turn_aborted', turn_id: 'q3' }),
    resp({ type: 'function_call', name: 'request_user_input', arguments: '{"questions":[{"question":"No id"}]}' }),
    ...Array.from({ length: 130 }, (_, i) => call(`bulk${i}`, 'request_user_input', { questions: [{ question: `Q${i}` }] })),
    call('sp1', 'spawn_agent', { message: 'Review the code', agent_type: 'explorer' }, 'collaboration'),
    call('sp1', 'spawn_agent', { message: 'ignored duplicate' }, 'collaboration'),
    call('sp2', 'spawn_agent', { task_name: 'worker_a', message: 'gAAAAAB' + 'x'.repeat(60) }, 'collaboration'),
    call('sp3', 'spawn_agent', { prompt: 'old format' }),
    call('sp4', 'spawn_agent', { task: 'older format' }),
    call('sp5', 'spawn_agent', {}),
    call('sm1', 'send_message', { target: '/root/review', message: 'hi' }, 'collaboration'),
    done({ type: 'SubAgentActivity', id: 'sp1', kind: 'started', agent_path: '/root/review_tests', agent_thread_id: CHILD }),
    done({ type: 'SubAgentActivity', id: 'sp1', kind: 'started', agent_path: '/root/review_tests' }),
    done({ type: 'SubAgentActivity', id: 'sp2', kind: 'started', agent_path: '/root/worker_a' }),
    done({ type: 'SubAgentActivity', id: 'sp9', kind: 'started', agent_path: '/root/worker_z', agent_thread_id: 'bad' }),
    done({ type: 'CollabAgentToolCall', id: 'sp3', tool: 'spawn_agent', prompt: 'old format', receiver_thread_ids: [CHILD] }),
    call('ex1', 'exec', JSON.stringify({}), undefined),
    resp({ type: 'custom_tool_call', name: 'exec', input: 'await tools.user_messaging.send_message({text: "Found it"})', call_id: 'ex2' }),
    resp({
      type: 'function_call',
      name: 'exec',
      arguments: '{}',
      call_id: 'ex3',
      input: 'tools.update_plan({plan: [{step: "S1", status: "pending"}]})',
    }),
  ];
}

function codeModeCorpus(): string[] {
  const delivered = (callId: string, text: string, marker: string) =>
    JSON.stringify({
      timestamp: new Date(BASE + 500_000).toISOString(),
      type: 'response_item',
      payload: { type: 'message', id: callId, role: 'assistant', content: [{ type: 'output_text', text }] },
      metadata: { delivered_assistant_message: marker },
    });
  return [
    meta(),
    resp({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'ctx' }] }),
    delivered('dm1', 'Found the bug', 'codex:code-mode-delivery:v1:complete'),
    delivered('dm2', 'Cut text', 'codex:code-mode-delivery:v1:incomplete:Cut text here'),
    delivered('dm3', 'x', 'other'),
    resp({
      type: 'agent_message',
      recipient: '/root/child',
      content: [{ type: 'input_text', text: 'Message Type: NEW_TASK\nTask name: /root/child\nSender: /root\nPayload:\nWrite the docs' }],
    }),
    resp({ type: 'agent_message', recipient: '/root/child', content: 'later one' }),
    resp({ type: 'agent_message', recipient: '/root', content: 'root result' }),
    resp({ type: 'agent_message', content: 'no recipient' }),
    resp({
      type: 'agent_message',
      recipient: '/root/other',
      content: [{ type: 'input_text', text: 'Message Type: NEW_TASK\nTask name:  /root/other_task\nSender: /root' }],
    }),
    resp({ type: 'something_else' }),
    resp({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'plain assistant' }] }),
    resp({ type: 'reasoning' }),
  ];
}

function childCorpus(): string[] {
  const o = (ordinal: number, text: string) => done({ type: 'UserMessage', id: `i${ordinal}`, content: text }, { ordinal });
  return [
    meta(
      {
        session_id: PARENT,
        source: {
          subagent: {
            thread_spawn: {
              parent_thread_id: PARENT,
              depth: 1,
              agent_nickname: 'Kepler',
              agent_role: 'explorer',
              agent_path: '/root/review',
            },
          },
        },
        subagent_history_start_ordinal: 3,
      },
      CHILD,
    ),
    line('session_meta', { id: PARENT, session_id: PARENT, cwd: '/parent', history_mode: 'paginated' }),
    o(0, 'inherited zero'),
    o(2, 'inherited two'),
    o(3, 'child prompt'),
    o(4, 'child second'),
    done({ type: 'UserMessage', id: 'noord', content: 'no ordinal' }),
    ev({ type: 'task_started', turn_id: 'k1' }),
    ev({ type: 'turn_aborted', turn_id: 'k1', reason: 'interrupted' }),
    ev({ type: 'turn_aborted', turn_id: 'k1' }),
    done({ type: 'CollabAgentToolCall', id: 'co1', tool: 'send_message', prompt: 'hi' }),
    done({
      type: 'DynamicToolCall',
      id: 'd1',
      tool: 'send_message',
      arguments: { target: '/root', message: 'x' },
      namespace: 'collaboration',
    }),
    line('session_meta', { id: CHILD }),
  ];
}

function noMetaCorpus(): string[] {
  return [
    ev({ type: 'agent_message', message: 'x' }),
    ev({ type: 'user_message', message: 'ignored in legacy? no' }),
    done({ type: 'UserMessage', id: 'u', content: 'prompt in inferred legacy' }),
    done({ type: 'CommandExecution', id: 'c', command: 'ls', exit_code: 0 }),
    JSON.stringify({ type: 'event_msg', payload: { type: 'task_started' } }),
    JSON.stringify({ timestamp: 'garbage', type: 'event_msg', payload: { type: 'agent_message', message: 'bad ts' } }),
    JSON.stringify({ timestamp: new Date(BASE).toISOString(), type: 'event_msg', ordinal: 5, payload: { type: 'agent_reasoning' } }),
    JSON.stringify({
      timestamp: new Date(BASE + 1000).toISOString(),
      type: 'event_msg',
      ordinal: 5,
      payload: { type: 'user_message', message: 'ord' },
    }),
  ];
}

function paginatedFirstCorpus(): string[] {
  return [
    done({ type: 'UserMessage', id: 'u', content: 'prompt in inferred paginated' }),
    ev({ type: 'user_message', message: 'dup' }),
    resp({ type: 'function_call_output', call_id: 'zz', output: 'x' }),
    done({ type: 'Extension', id: 'x2', kind: 'clock.sleep', durationMs: 5 }),
    resp({ type: 'web_search_call', action: { query: 'q' } }),
  ];
}

function malformedCorpus(): string[] {
  return [
    '',
    '   ',
    'not json',
    '{"truncated": ',
    'null',
    '42',
    '"text"',
    '[]',
    '[1,2]',
    '{}',
    '{"type":"event_msg"}',
    '{"type":"event_msg","payload":null}',
    '{"type":"event_msg","payload":"str"}',
    '{"type":"event_msg","payload":[]}',
    '{"type":"event_msg","payload":{}}',
    '{"type":"event_msg","payload":{"type":42}}',
    '{"type":"response_item","payload":{"type":"function_call","call_id":7,"name":9,"arguments":"{bad"}}',
    '{"type":"response_item","payload":{"type":"function_call_output","call_id":"x","output":null}}',
    '{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"CommandExecution","command":{"a":1}}}}',
    '{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"FileChange","changes":"str"}}}',
    '{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall","server":1,"tool":2,"arguments":[1]}}}',
    '{"type":"event_msg","payload":{"type":"task_complete","error":{"message":5},"duration_ms":"x"}}',
    '{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":"a","output_tokens":null}}}}',
    '{"type":"turn_context","payload":{"model":5}}',
    '{"type":"session_meta","payload":{}}',
    '{"type":"session_meta","payload":{"id":"not-uuid","history_mode":"weird"}}',
    '{"type":"compacted","payload":{}}',
    '{"type":["x"],"payload":{}}',
  ];
}

interface Scenario {
  name: string;
  lines: () => string[];
  options?: { activities?: boolean };
  prime?: boolean;
}

const SCENARIOS: Scenario[] = [
  { name: 'paginated', lines: paginatedCorpus },
  { name: 'paginated-no-activities', lines: paginatedCorpus, options: { activities: false } },
  { name: 'legacy', lines: legacyCorpus },
  { name: 'questions-and-spawns', lines: questionsCorpus },
  { name: 'code-mode', lines: codeModeCorpus },
  { name: 'subagent-inheritance', lines: childCorpus },
  { name: 'no-meta-legacy', lines: noMetaCorpus },
  { name: 'no-meta-paginated', lines: paginatedFirstCorpus },
  { name: 'malformed', lines: malformedCorpus },
  { name: 'malformed-after-meta', lines: () => [meta(), ...malformedCorpus()] },
];

/** The state as plain JSON (Maps become entry lists). */
function snapshot(state: CodexState): unknown {
  return {
    ...state,
    pending: [...state.pending],
    asking: [...state.asking],
    spawns: [...state.spawns],
  };
}

function runScenario(scenario: Scenario): unknown {
  clock = 0;
  const lines = scenario.lines();
  const state = createCodexState();
  const ctx = { idPrefix: 'acc:t', now: BASE, ...scenario.options };
  const results = lines.map((raw) => parseRolloutLine(state, raw, ctx));
  return { results, state: snapshot(state), metas: lines.map((raw) => metaFromLine(raw) ?? null) };
}

function roundFloats(_key: string, value: unknown): unknown {
  return typeof value === 'number' && !Number.isInteger(value) ? Math.round(value * 1000) / 1000 : value;
}

function corpus(): Record<string, unknown> {
  return Object.fromEntries(SCENARIOS.map((scenario) => [scenario.name, JSON.parse(JSON.stringify(runScenario(scenario), roundFloats))]));
}

describe('rollout parser golden', () => {
  it('matches the recorded output for every scenario', () => {
    const actual = corpus();
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN_FILE)) {
      writeFileSync(GOLDEN_FILE, JSON.stringify(actual, null, 1) + '\n');
      return;
    }
    const golden = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as Record<string, unknown>;
    for (const scenario of SCENARIOS) expect(actual[scenario.name], scenario.name).toEqual(golden[scenario.name]);
  });
});
