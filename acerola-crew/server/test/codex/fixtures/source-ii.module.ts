// SYNTHETIC builders for Task 15 (CodexSource II): the request_user_input question, spawn_agent and the SubAgentActivity
// of multi-agent v2, a grandchild (depth 2), a forked subagent and background commands (unified exec and code mode).
// The formats follow the Codex 0.160.1 research (c-rollout.md, c-agents.md §6); nothing here comes from real conversations.
import { RolloutFixtures, SOURCES } from './fixtures.module';

const isoTimestamp = (time: number) => new Date(time).toISOString();

function line(type: string, payload: Record<string, unknown>, time: number): string {
  return JSON.stringify({ timestamp: isoTimestamp(time), type, payload });
}

/** event_msg item_completed of any TurnItem. */
export function itemLine(thread: string, turn: string, item: Record<string, unknown>, time: number): string {
  return line(
    'event_msg',
    { type: 'item_completed', thread_id: thread, turn_id: turn, item, started_at_ms: time - 10, completed_at_ms: time },
    time,
  );
}

/** session_meta.source of a grandchild: a subagent (depth 2) of another subagent. */
export function grandchildSource(parent: string, role = 'worker') {
  return { subagent: { thread_spawn: { parent_thread_id: parent, depth: 2, agent_nickname: 'Hubble', agent_role: role } } };
}

/** Builders for the request_user_input question and its answer. */
export const QuestionFixtures = {
  /** request_user_input (the synchronous question) still without output. */
  ask(callId: string, question: string, time: number): string {
    return RolloutFixtures.functionCall(
      callId,
      'request_user_input',
      { questions: [{ id: 'q1', header: 'Dúvida', question, options: [{ label: 'Sim' }, { label: 'Não' }] }] },
      time,
    );
  },
  /** The output of request_user_input: the answer arrived. */
  answer(callId: string, time: number): string {
    return RolloutFixtures.functionOutput(callId, '{"answers":{"q1":{"answers":["Sim"]}}}', time);
  },
};

/** Builders for spawn_agent and the subagent activity it produces. */
export const SpawnFixtures = {
  /** spawn_agent of multi-agent v2 (collaboration namespace). */
  spawnAgent(callId: string, message: string, time: number, taskName = 'tarefa_sintetica'): string {
    return RolloutFixtures.functionCall(
      callId,
      'spawn_agent',
      { task_name: taskName, message, agent_type: 'worker', fork_turns: 'none' },
      time,
      'collaboration',
    );
  },
  /** SubAgentActivity started (in the parent's rollout): the child was born, with its thread id. */
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  started(thread: string, turn: string, callId: string, child: string, time: number, taskName = 'tarefa_sintetica'): string {
    return itemLine(
      thread,
      turn,
      { type: 'SubAgentActivity', id: callId, kind: 'started', agent_thread_id: child, agent_path: `/root/${taskName}` },
      time,
    );
  },
};

/** Builders for shell commands, unified exec sessions and code mode cells. */
export const BashFixtures = {
  /** exec_command (unified exec). */
  exec(callId: string, cmd: string, time: number): string {
    return RolloutFixtures.functionCall(
      callId,
      'exec_command',
      { cmd, workdir: '/projetos/loja', yield_time_ms: 10_000, max_output_tokens: 4_000 },
      time,
    );
  },
  /** Output of exec_command (or write_stdin) with the process still alive: "Process running with session ID N". */
  running(callId: string, session: number, time: number, output = 'ouvindo na porta 5173'): string {
    return RolloutFixtures.functionOutput(
      callId,
      `Chunk ID: c${session}\nWall time: 10.0 seconds\nProcess running with session ID ${session}\nOriginal token count: 4\nOutput:\n${output}`,
      time,
    );
  },
  /** Output with the process ended: "Process exited with code N". */
  exited(callId: string, code: number, time: number, output = 'fim'): string {
    return RolloutFixtures.functionOutput(
      callId,
      `Chunk ID: e${code}\nWall time: 1.0 seconds\nProcess exited with code ${code}\nOriginal token count: 2\nOutput:\n${output}`,
      time,
    );
  },
  /** write_stdin on session N (empty chars = just read). */
  stdin(callId: string, session: number, time: number): string {
    return RolloutFixtures.functionCall(
      callId,
      'write_stdin',
      { session_id: session, chars: '', yield_time_ms: 30_000, max_output_tokens: 4_000 },
      time,
    );
  },
  /** item_completed CommandExecution of session N's process, when it ends. */
  // quality-allow: positional fixture builder, called with these arguments by many test files outside this change
  procDone(thread: string, turn: string, id: string, session: number, exit: number, time: number, script = 'npm run dev'): string {
    return itemLine(
      thread,
      turn,
      {
        type: 'CommandExecution',
        id,
        process_id: String(session),
        command: ['/bin/zsh', '-lc', script],
        cwd: 'file:///projetos/loja',
        parsed_cmd: [{ type: 'unknown', cmd: script }],
        source: 'unified_exec_startup',
        status: exit === 0 ? 'completed' : 'failed',
        aggregated_output: '',
        exit_code: exit,
        duration: { secs: 48, nanos: 0 },
      },
      time,
    );
  },
  /** exec of code mode (custom tool with JS). */
  code(callId: string, javascript: string, time: number): string {
    return RolloutFixtures.customToolCall(callId, 'exec', javascript, time);
  },
  /** Output of the code mode exec (input_text list), e.g. "Script running with cell ID N". */
  codeOutput(callId: string, text: string, time: number): string {
    return line('response_item', { type: 'custom_tool_call_output', call_id: callId, output: [{ type: 'input_text', text }] }, time);
  },
  /** wait {cell_id} of code mode. */
  wait(callId: string, cell: string, time: number): string {
    return RolloutFixtures.functionCall(callId, 'wait', { cell_id: cell, yield_time_ms: 30_000, max_tokens: 2_000 }, time);
  },
  /** Output of wait (input_text list). */
  waitOutput(callId: string, text: string, time: number): string {
    return line('response_item', { type: 'function_call_output', call_id: callId, output: [{ type: 'input_text', text }] }, time);
  },
};

/**
 * item_completed CommandExecution (pwsh) with the given parsed_cmd: with a known type, reclassifies the exec_command
 * function_call of the same id (RolloutFixtures.command always writes `zsh -lc` and parsed unknown).
 */
// quality-allow: positional fixture builder, called with these arguments by many test files outside this change
export function commandParsed(thread: string, turn: string, id: string, script: string, parsed: unknown[], time: number): string {
  const entry = JSON.parse(RolloutFixtures.command(thread, turn, id, script, { at: time, output: 'ok' }));
  entry.payload.item.command = ['pwsh.exe', '-Command', script];
  entry.payload.item.parsed_cmd = parsed;
  return JSON.stringify(entry);
}

/** The same line with `ordinal` (for a fork's inheritance: ordinal < subagent_history_start_ordinal). */
export function withOrdinal(raw: string, ordinal: number): string {
  const entry = JSON.parse(raw) as Record<string, unknown>;
  return JSON.stringify({ timestamp: entry.timestamp, ordinal, type: entry.type, payload: entry.payload });
}

/** Child cwd in the forkRollout rollout. */
export const FORK_CWD = '/projetos/filho';

/**
 * Rollout of a forked subagent (subagent_history_start_ordinal = 4, cwd FORK_CWD): the header and the rest, which is the
 * end window when the header is left out. The rest carries the parent's session_meta copy (cwd /projetos/pai), the
 * inherited history (ordinal 2 and 3: `ls`) and the child's turn (npm test and the apply_patch of FORK_CWD/src/a.ts).
 */
export function forkRollout(child: string, parent: string, time: number): { header: string; rest: string[] } {
  const meta = JSON.parse(
    RolloutFixtures.meta(child, { at: time, cwd: FORK_CWD, sessionId: parent, source: SOURCES.sub(parent, 'worker') }),
  ) as {
    payload: Record<string, unknown>;
  };
  meta.payload.subagent_history_start_ordinal = 4;
  const patch = `*** Begin Patch\n*** Update File: ${FORK_CWD}/src/a.ts\n@@\n-a\n+b\n*** End Patch`;
  return {
    header: withOrdinal(JSON.stringify(meta), 0),
    rest: [
      withOrdinal(RolloutFixtures.meta(parent, { at: time - 60_000, cwd: '/projetos/pai' }), 1),
      withOrdinal(RolloutFixtures.functionCall('old', 'shell_command', { command: 'ls' }, time - 50_000), 2),
      withOrdinal(RolloutFixtures.functionOutput('old', 'Exit code: 0\nOutput:\na.ts', time - 49_000), 3),
      withOrdinal(RolloutFixtures.taskStarted('s1', time + 1_000), 4),
      withOrdinal(RolloutFixtures.functionCall('new', 'shell_command', { command: 'npm test' }, time + 2_000), 5),
      withOrdinal(RolloutFixtures.customToolCall('p1', 'apply_patch', patch, time + 3_000), 6),
    ],
  };
}
