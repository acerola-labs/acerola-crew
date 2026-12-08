// Interpretation of the Codex rollouts (<CODEX_HOME>/sessions/YYYY/MM/DD/rollout-<time>-<thread>.jsonl): each line
// updates a CodexState (model, title, numbers, open turn...) and can generate activities (what the character is
// doing) and signals (turn started/finished, plan usage, GitHub event).
//
// Formats (the `history_mode` of session_meta; absent = legacy):
// - paginated (default since 0.158): the conversation comes from `event_msg` `item_completed` (UserMessage, AgentMessage,
//   Reasoning, CommandExecution, FileChange, McpToolCall...). The `response_item`s are the context sent to the model
//   (there are injected messages): only tool calls still without a result count, as an activity in progress;
// - legacy (old threads): `event_msg` user_message/agent_message/agent_reasoning and the `response_item`
//   function_call/function_call_output pairs (exec_command_end only existed in old versions). Basics only.
// Activity ids use the call_id (= id of the completed item = tool_use_id of the hooks): the call seen in progress,
// the PreToolUse hook and the completed item all fall into the same activity.
// Tokens: the `total_token_usage` of token_count is cumulative and the cache is ALREADY included in input (do not add it again).
// Inheritance: only the first session_meta counts; in a forked subagent, the lines with ordinal < subagent_history_start_ordinal
// (and the parent's session_meta, copied right after the header) belong to the parent and are left out.
// Special handling: request_user_input without output (signal 'asking'; the output or the end of the turn give 'answered'),
// tools.update_plan in the code mode JS, children of multiagent v2 (SubAgentActivity started counts and gives the 'spawn'
// signal; the task that arrives via agent_message is the child's title) and extensions (web.search, clock.sleep, image_gen, web::run).
// Unknown line types are ignored; an invalid line never breaks the reading.
import { describeTool, SPECIAL, type ActivityDescription } from '../../../shared/activity.module';
import { tr } from '../../../shared/i18n.module';
import type { Activity } from '../../../shared/types.type';
import { detectGitHubResult, githubCallOf } from '../github.util';
import type { ParsedActivity } from '../transcript.util';
import { maskedCut, maskedText, plainText } from './rollout-mask.module';
import { codexAgentPath, isThreadId, parseSessionMeta, usageFromRateLimits, type RolloutMeta } from './rollout-meta.util';
import {
  agentTask,
  applyMeta,
  askSummary,
  contentText,
  firstLine,
  firstText,
  MAX_PENDING,
  messageTask,
  outputOf,
  promptText,
  spawnTitle,
  titleText,
  type CodexLineResult,
  type CodexParseContext,
  type CodexState,
} from './rollout-state.module';
import {
  commandText,
  deliveredMessage,
  describeCodexPrompt,
  describeCodexTool,
  fileChanges,
  mcpName,
  parsedCmdActivity,
  parseArguments,
  pathFromUri,
  planFromScript,
  planTasks,
  sleepDesc,
  userMessagingText,
  webDesc,
} from './rollout-tools.util';
import { num, rec, str, toMs, type Rec } from './rollout-util.util';

export { isEncryptedText, maskedCut } from './rollout-mask.module';
export { codexAgentPath, isThreadId, parseSessionMeta, usageFromRateLimits } from './rollout-meta.util';
export type { HistoryMode, RolloutMeta } from './rollout-meta.util';
export { applyMeta, contentText, createCodexState, promptText } from './rollout-state.module';
export type { CodexLineResult, CodexParseContext, CodexSignal, CodexState } from './rollout-state.module';
export {
  commandText,
  deliveredMessage,
  describeCodexPrompt,
  describeCodexTool,
  fileChanges,
  mcpName,
  parseArguments,
  patchFiles,
  pathFromUri,
  planTasks,
  userMessagingText,
} from './rollout-tools.util';
export type { FileChangeEntry } from './rollout-tools.util';

class RolloutLineParser {
  readonly out: CodexLineResult;
  private readonly withActivities: boolean;

  constructor(
    private readonly state: CodexState,
    private readonly ctx: CodexParseContext,
    private readonly j: Rec,
    private readonly timestamp: number,
  ) {
    this.withActivities = ctx.activities !== false;
    this.out = { activities: [], signals: [], changed: false, at: timestamp };
  }

  /**
   * Stable key of an activity without its own id: the line's `ordinal` (when Codex writes it) or its time,
   * plus the position inside the line. A re-read of the file generates the same keys (so the Office does not duplicate them).
   */
  private autoKey(): string {
    const ordinal = num(this.j.ordinal);
    const base = ordinal !== undefined ? `o${ordinal}` : `t${this.timestamp.toString(36)}`;
    const index = this.autoKeys++;
    return index ? `${base}:${index}` : base;
  }

  private autoKeys = 0;

  private push(
    desc: ActivityDescription,
    opts: { key?: string; tool?: string; current?: boolean; durationMs?: number; callId?: string; replace?: boolean } = {},
  ): void {
    if (!this.withActivities) return;
    const key = opts.key ?? this.autoKey();
    const activity: Activity = { id: `${this.ctx.idPrefix}#${key}`, at: this.timestamp, ...desc };
    if (opts.tool) activity.tool = opts.tool;
    if (opts.durationMs !== undefined) activity.durationMs = opts.durationMs;
    if (desc.kind === 'error') activity.error = true;
    const current = opts.current ?? true;
    const parsed: ParsedActivity = opts.callId ? { activity, current, toolUseId: opts.callId } : { activity, current };
    if (opts.replace) parsed.replace = true;
    this.out.activities.push(parsed);
    if (current) this.state.current = { id: activity.id, kind: desc.kind, at: this.timestamp, callId: opts.callId };
  }

  private changed(): void {
    this.out.changed = true;
  }

  /** Who is calling, for describeCodexTool (the destination of send_message). */
  private from(): { agentPath?: string } {
    return { agentPath: codexAgentPath(this.state.meta) };
  }

  private paginated(): boolean {
    return this.state.mode === 'paginated';
  }

  /** A paginated item was seen: that is the format (the window at the end may not have the session_meta). */
  private sawPaginated(): void {
    this.state.mode ??= 'paginated';
  }

  run(): void {
    const payload = rec(this.j.payload);
    if (!payload) return;
    switch (this.j.type) {
      case 'session_meta': {
        const meta = parseSessionMeta(payload, this.timestamp);
        applyMeta(this.state, meta);
        this.out.signals.push({ type: 'meta', meta });
        this.changed();
        return;
      }
      case 'turn_context':
        return this.model(payload.model);
      case 'event_msg':
        return this.event(payload);
      case 'response_item':
        return this.responseItem(payload);
      case 'compacted':
        if (!this.paginated()) this.push(SPECIAL.compact());
        return;
      default:
        return;
    }
  }

  private model(value: unknown): void {
    const modelName = str(value);
    if (!modelName || modelName === this.state.model) return;
    this.state.model = modelName;
    this.changed();
  }

  // ---------------------------------------------------------------- event_msg

  private event(payload: Rec): void {
    switch (payload.type) {
      case 'item_completed':
        return this.item(rec(payload.item));
      case 'task_started':
      case 'turn_started':
        this.closeAsks();
        this.state.turnOpen = true;
        this.out.signals.push({ type: 'turnStart' });
        return;
      case 'task_complete':
      case 'turn_complete': {
        this.endTurn(false);
        const durationMs = num(payload.duration_ms);
        const err = rec(payload.error);
        const turn = str(payload.turn_id) ?? this.autoKey();
        // With an error (e.g. usage limit), the completion carries the error: an item before it would wipe out the "Done" swap
        // synthesized in the Office (two "Done"), and after it, as current, would make completeSub synthesize another one.
        const desc = err ? SPECIAL.turnFailed(durationMs, firstLine(str(err.message) ?? '')) : SPECIAL.turnDone(durationMs);
        this.push(desc, { key: `${turn}:done`, durationMs });
        return;
      }
      case 'turn_aborted':
        this.endTurn(true);
        // In a subagent (and a grandchild), "interrupted" is Codex aborting the child when the parent ends, not you.
        if (payload.reason === 'interrupted' || payload.reason === undefined)
          this.push(SPECIAL.interrupted(!this.state.meta?.parentThreadId), { key: `${str(payload.turn_id) ?? this.autoKey()}:int` });
        return;
      case 'token_count':
        return this.tokens(payload);
      case 'thread_settings_applied':
        return this.model(rec(payload.thread_settings)?.model);
      // ---- legacy (old threads): basics only
      case 'user_message':
        if (this.paginated()) return;
        this.state.mode ??= 'legacy';
        return this.prompt(str(payload.message) ?? '', Array.isArray(payload.images) ? payload.images.length : 0);
      case 'agent_message': {
        if (this.paginated()) return;
        this.state.mode ??= 'legacy';
        const text = str(payload.message);
        if (text) this.push(SPECIAL.respond(maskedCut(text)));
        this.progress();
        return;
      }
      case 'agent_reasoning':
        if (this.paginated()) return;
        return this.think();
      case 'exec_command_end':
        if (this.paginated()) return;
        return this.command({
          id: str(payload.call_id),
          command: payload.command,
          parsed: payload.parsed_cmd,
          exitCode: num(payload.exit_code),
          output: str(payload.aggregated_output) ?? str(payload.formatted_output) ?? str(payload.stdout) ?? '',
          status: str(payload.status),
        });
      case 'patch_apply_end':
        if (this.paginated()) return;
        return this.fileChange(str(payload.call_id), payload.changes, payload.success === false ? 'failed' : str(payload.status));
      case 'mcp_tool_call_end': {
        if (this.paginated()) return;
        const inv = rec(payload.invocation) ?? {};
        return this.mcp(str(payload.call_id), inv.server, inv.tool, inv.arguments, rec(payload.result), undefined);
      }
      case 'context_compacted':
        if (this.paginated()) return;
        this.push(SPECIAL.compact());
        return;
      default:
        return;
    }
  }

  private endTurn(aborted: boolean): void {
    this.state.turnOpen = false;
    this.state.pending.clear();
    this.closeAsks();
    this.out.signals.push({ type: 'turnEnd', aborted });
  }

  /** request_user_input called and still without output: the question stays open and the agent waits for you. */
  private ask(callId: string, questions: unknown): void {
    const summary = askSummary(questions);
    this.state.asking.set(callId, summary);
    if (this.state.asking.size > MAX_PENDING) this.state.asking.delete(this.state.asking.keys().next().value as string);
    this.out.signals.push({ type: 'asking', questions: summary });
  }

  /** The output of an open request_user_input: answered. false = it was not an open question. */
  private answer(callId: string): boolean {
    const summary = this.state.asking.get(callId);
    if (summary === undefined) return false;
    this.state.asking.delete(callId);
    this.out.signals.push({ type: 'answered' });
    this.push(SPECIAL.answered(summary || undefined), { key: `${callId}:ans` });
    return true;
  }

  /**
   * End of the turn (or a new turn) with an open question: nobody waits for the answer anymore. The 'answered' goes out BEFORE
   * turnEnd/turnStart, so that whoever applies the signals in order ends on the turn's status.
   */
  private closeAsks(): void {
    if (!this.state.asking.size) return;
    this.state.asking.clear();
    this.out.signals.push({ type: 'answered' });
  }

  private progress(): void {
    this.out.signals.push({ type: 'progress' });
  }

  private tokens(payload: Rec): void {
    const total = rec(rec(payload.info)?.total_token_usage);
    if (total) {
      // Cumulative: assign (the input already includes the cache; the output already includes the reasoning).
      const tin = num(total.input_tokens) ?? 0;
      const tout = num(total.output_tokens) ?? 0;
      if (tin !== this.state.stats.tokensIn || tout !== this.state.stats.tokensOut) {
        this.state.stats.tokensIn = tin;
        this.state.stats.tokensOut = tout;
        this.changed();
      }
    }
    const rateLimits = rec(payload.rate_limits);
    if (!rateLimits) return;
    const plan = str(rateLimits.plan_type);
    if (plan) this.state.planType = plan;
    const usage = usageFromRateLimits(rateLimits, this.timestamp);
    if (!usage) return;
    if (!this.state.usage || usage.fetchedAt >= this.state.usage.fetchedAt) this.state.usage = usage;
    this.out.signals.push(plan ? { type: 'usage', usage, plan } : { type: 'usage', usage });
  }

  private think(key?: string): void {
    const cur = this.state.current;
    // A single "Thinking…" followed (the reasoning comes in several pieces).
    if (cur?.kind === 'think' && this.timestamp - cur.at < 30_000) return;
    this.push(SPECIAL.think(), { key });
  }

  private prompt(raw: string, images: number, key?: string): void {
    const text = promptText(raw) || (images ? tr('[imagem]') : '');
    if (!text) return;
    if (this.state.title === undefined) {
      this.state.title = titleText(text);
      this.changed();
    }
    this.push(describeCodexPrompt(text), { key });
  }

  // ---------------------------------------------------------------- item_completed (paginated)

  private item(item: Rec | undefined): void {
    if (!item) return;
    const id = str(item.id);
    switch (item.type) {
      case 'UserMessage': {
        this.sawPaginated();
        const { text, images } = contentText(item.content);
        return this.prompt(text, images, id);
      }
      case 'AgentMessage': {
        this.sawPaginated();
        const text = contentText(item.content).text.trim();
        if (text) this.push(SPECIAL.respond(maskedCut(text)), { key: id });
        this.progress();
        return;
      }
      case 'Reasoning':
        this.sawPaginated();
        this.progress();
        return this.think(id);
      case 'CommandExecution':
        this.sawPaginated();
        this.state.stats.toolCalls++;
        this.changed();
        return this.command({
          id,
          command: item.command,
          parsed: item.parsed_cmd,
          exitCode: num(item.exit_code),
          output: str(item.aggregated_output) ?? '',
          status: str(item.status),
        });
      case 'FileChange':
        this.sawPaginated();
        this.state.stats.toolCalls++;
        this.changed();
        return this.fileChange(id, item.changes, str(item.status));
      case 'McpToolCall':
        this.sawPaginated();
        this.state.stats.toolCalls++;
        this.changed();
        return this.mcp(id, item.server, item.tool, item.arguments, rec(item.result), str(rec(item.error)?.message), str(item.status));
      case 'WebSearch':
        this.sawPaginated();
        this.state.stats.toolCalls++;
        this.changed();
        this.done(id);
        this.push(describeTool('WebSearch', { query: maskedText(item.query) }), { key: id, tool: 'WebSearch', callId: id });
        return;
      case 'ImageView': {
        this.sawPaginated();
        const path = pathFromUri(item.path);
        this.done(id);
        this.push(describeTool('Read', { file_path: path ?? 'imagem.png' }), { key: id, tool: 'Read', callId: id });
        return;
      }
      case 'ContextCompaction':
        this.sawPaginated();
        this.push(SPECIAL.compact(), { key: id });
        return;
      case 'CollabAgentToolCall': {
        this.sawPaginated();
        const tool = str(item.tool) ?? 'spawn_agent';
        if (tool === 'spawn_agent') {
          const prompt = plainText(item.prompt);
          this.spawned(
            id,
            Array.isArray(item.receiver_thread_ids) ? item.receiver_thread_ids[0] : undefined,
            prompt ? titleText(prompt) : '',
          );
        }
        this.done(id);
        const { desc, tool: name } = describeCodexTool(tool, { prompt: item.prompt }, undefined, this.from());
        this.push(desc, { key: id, tool: name, callId: id });
        this.progress();
        return;
      }
      case 'SubAgentActivity':
        return this.subAgentActivity(id, item);
      case 'Extension':
        return this.extension(id, item);
      case 'Plan':
        this.sawPaginated();
        this.push(describeTool('ExitPlanMode', {}), { key: id, tool: 'Plan' });
        return;
      case 'DynamicToolCall': {
        this.sawPaginated();
        this.done(id);
        const { desc, tool } = describeCodexTool(
          str(item.tool) ?? 'ferramenta',
          rec(item.arguments) ?? {},
          str(item.namespace),
          this.from(),
        );
        this.push(desc, { key: id, tool, callId: id });
        return;
      }
      default:
        return;
    }
  }

  /** spawn_agent called: keeps the child's title until SubAgentActivity started (the same call_id). */
  private rememberSpawn(callId: string, title: string): void {
    if (this.state.spawns.has(callId)) return;
    this.state.spawns.set(callId, { title, counted: false });
    if (this.state.spawns.size > MAX_PENDING) this.state.spawns.delete(this.state.spawns.keys().next().value as string);
  }

  /**
   * A child was born (SubAgentActivity started or CollabAgentToolCall spawn_agent): counts it once per id and emits the
   * spawn with the title saved from spawn_agent (otherwise `fallback`). Returns the title ('' = no title), or undefined if
   * this id had already been counted.
   */
  private spawned(id: string | undefined, child: unknown, fallback: string): string | undefined {
    const known = id !== undefined ? this.state.spawns.get(id) : undefined;
    if (known?.counted) return undefined;
    const title = known?.title || fallback;
    if (id !== undefined) {
      this.state.spawns.set(id, { title, counted: true });
      if (this.state.spawns.size > MAX_PENDING) this.state.spawns.delete(this.state.spawns.keys().next().value as string);
    }
    this.state.stats.subagents++;
    this.changed();
    if (title) this.out.signals.push(isThreadId(child) ? { type: 'spawn', childThreadId: child, title } : { type: 'spawn', title });
    return title;
  }

  /**
   * Multiagent v2: only `started` matters (it counts the child and emits the spawn; without the spawn_agent seen, it becomes the
   * delegation activity). interacted/completed/interrupted are left out: no activity, count or progress (the child's completed
   * arrives in the parent's rollout and must not remove its wait for approval).
   */
  private subAgentActivity(id: string | undefined, item: Rec): void {
    if (item.kind !== 'started') return;
    const seen = id !== undefined && this.state.spawns.has(id);
    const task = agentTask(str(item.agent_path));
    const title = this.spawned(id, item.agent_thread_id, task ? titleText(task) : '');
    if (title === undefined) return;
    this.done(id);
    if (seen) return; // the delegation activity already came out with spawn_agent (same id)
    const { desc, tool } = describeCodexTool('spawn_agent', { message: title || undefined });
    this.push(desc, { key: id, tool, callId: id });
  }

  /**
   * Extension item (camelCase): web.search (search in the code mode), clock.sleep (id = call_id of the function_call: it falls into the
   * same activity) and image_gen.*. Any other type generates nothing. In legacy, the function_call already counted the tool (the
   * clock.sleep Extension is also written there); it does not call sawPaginated, for the same reason.
   */
  private extension(id: string | undefined, item: Rec): void {
    const kind = str(item.kind) ?? '';
    let described: { desc: ActivityDescription; tool: string };
    if (kind === 'web.search') described = webDesc(item.action, str(item.query));
    else if (kind === 'clock.sleep') described = { desc: sleepDesc(), tool: 'clock.sleep' };
    else if (kind.startsWith('image_gen')) {
      const prompt = str(item.revisedPrompt);
      const desc: ActivityDescription = { kind: 'other', icon: '🎨', text: tr('Gerando imagem') };
      if (prompt) desc.detail = maskedCut(prompt, 300);
      described = { desc, tool: 'image_gen' };
    } else return;
    if (this.state.mode !== 'legacy') {
      this.state.stats.toolCalls++;
      this.changed();
    }
    this.done(id);
    this.push(described.desc, {
      key: id,
      tool: described.tool,
      callId: id,
      durationMs: kind === 'clock.sleep' ? num(item.durationMs) : undefined,
    });
  }

  /** Completed call: leaves the in-progress list and removes the approval wait. */
  private done(callId: string | undefined): void {
    if (callId) this.state.pending.delete(callId);
    this.progress();
  }

  private command(cmd: { id?: string; command: unknown; parsed?: unknown; exitCode?: number; output: string; status?: string }): void {
    // Ended by Codex itself at the end of the turn (0.160.1: the code mode process writes the CommandExecution with code -1 after
    // task_complete, with or without output): it is neither an error nor what the agent is doing now; it is left out.
    if (this.state.turnOpen === false && cmd.exitCode === -1) {
      if (cmd.id) this.state.pending.delete(cmd.id);
      return;
    }
    const command = commandText(cmd.command);
    this.done(cmd.id);
    const key = cmd.id ?? this.autoKey();
    // The function_call (or the PreToolUse hook) with the same id already put the Bash heuristic in the office: the type coming
    // from parsed_cmd asks to replace it (without this the office keeps the first one).
    const parsed = parsedCmdActivity(cmd.parsed);
    this.push(parsed ?? describeTool('Bash', { command: maskedCut(command) }), {
      key,
      tool: 'Bash',
      callId: cmd.id,
      replace: parsed !== undefined,
    });
    if (cmd.status === 'declined') {
      this.push(SPECIAL.rejected('Bash'), { key: `${key}:r` });
      return;
    }
    const failed = cmd.status === 'failed' || (cmd.exitCode !== undefined && cmd.exitCode !== 0);
    if (failed)
      this.push(
        SPECIAL.error(
          'Bash',
          firstLine(cmd.output) ?? (cmd.exitCode !== undefined ? tr('Código de saída {0}', [cmd.exitCode]) : undefined),
        ),
        { key: `${key}:e`, tool: 'Bash' },
      );
    // GitHub: the same detection as Claude Code, with the command, the output and the exit code.
    const githubCall = command ? githubCallOf('Bash', { command }) : undefined;
    if (githubCall && cmd.status !== 'declined') {
      const content = failed ? `Exit code ${cmd.exitCode ?? 1}\n${cmd.output}` : cmd.output;
      const event = detectGitHubResult(githubCall, { content, tur: {}, isError: failed, branch: this.state.gitBranch });
      if (event) this.out.signals.push({ type: 'github', event, key });
    }
  }

  private fileChange(id: string | undefined, changes: unknown, status: string | undefined): void {
    this.done(id);
    const key = id ?? this.autoKey();
    const list = fileChanges(changes).slice(0, 8);
    if (!list.length) this.push(describeTool('Edit', {}), { key, tool: 'Edit', callId: id });
    list.forEach((change, i) => {
      const tool = change.kind === 'add' ? 'Write' : 'Edit';
      this.push(describeTool(tool, { file_path: change.movePath ?? change.path }), {
        key: i ? `${key}:${i}` : key,
        tool,
        callId: i ? undefined : id,
      });
    });
    if (status === 'declined') this.push(SPECIAL.rejected('Edit'), { key: `${key}:r` });
    else if (status === 'failed') this.push(SPECIAL.error('Edit'), { key: `${key}:e`, tool: 'Edit' });
  }

  private mcp(
    id: string | undefined,
    server: unknown,
    tool: unknown,
    args: unknown,
    result: Rec | undefined,
    error: string | undefined,
    status?: string,
  ): void {
    this.done(id);
    const name = mcpName(server, tool);
    const input = rec(args) ?? parseArguments(args);
    const key = id ?? this.autoKey();
    // Code mode: the message for you is the reply (the same key as the delivery saved as response_item).
    const said = userMessagingText(server, tool, input);
    if (said) {
      this.push(SPECIAL.respond(maskedCut(said)), { key });
      return;
    }
    this.push(describeTool(name, input), { key, tool: name, callId: id });
    const failed = !!error || status === 'failed' || result?.isError === true || result?.is_error === true;
    if (failed) this.push(SPECIAL.error(name, firstLine(error ?? contentText(result?.content).text)), { key: `${key}:e`, tool: name });
    const githubCall = githubCallOf(name, input);
    if (githubCall) {
      const event = detectGitHubResult(githubCall, {
        content: contentText(result?.content).text,
        tur: {},
        isError: failed,
        branch: this.state.gitBranch,
      });
      if (event) this.out.signals.push({ type: 'github', event, key });
    }
  }

  // ---------------------------------------------------------------- response_item

  private responseItem(payload: Rec): void {
    switch (payload.type) {
      case 'message': {
        // Only the reply delivered in the code mode (the other messages are the context sent to the model).
        const delivered = deliveredMessage(this.j);
        if (delivered) {
          this.push(SPECIAL.respond(maskedCut(delivered.text)), { key: delivered.id });
          this.progress();
        }
        return;
      }
      case 'function_call':
      case 'custom_tool_call': {
        const callId = str(payload.call_id) ?? str(payload.id);
        const name = str(payload.name) ?? 'ferramenta';
        const input =
          payload.type === 'custom_tool_call' ? { input: payload.input, command: payload.input } : parseArguments(payload.arguments);
        if (callId) {
          this.state.pending.set(callId, name);
          if (this.state.pending.size > MAX_PENDING) this.state.pending.delete(this.state.pending.keys().next().value as string);
        }
        if (this.state.mode === 'legacy') {
          this.state.stats.toolCalls++;
          this.changed();
        }
        // update_plan directly, or tools.update_plan({...}) in the code mode JS (only the literal is read; nothing is executed).
        const planArgs =
          name === 'update_plan' ? input : name === 'exec' && typeof payload.input === 'string' ? planFromScript(payload.input) : undefined;
        const tasks = planArgs && planTasks(planArgs);
        if (tasks) {
          this.state.tasks = tasks;
          this.changed();
        }
        // In-progress activity: the completed item (paginated) comes later with the same id and does not duplicate.
        const { desc, tool } = describeCodexTool(name, input, str(payload.namespace), this.from());
        this.push(desc, { key: callId, tool, callId });
        if (name === 'request_user_input') this.ask(callId ?? this.autoKey(), input.questions);
        if (name === 'spawn_agent' && callId) this.rememberSpawn(callId, spawnTitle(input));
        return;
      }
      case 'local_shell_call': {
        const callId = str(payload.call_id) ?? str(payload.id);
        if (callId) this.state.pending.set(callId, 'local_shell');
        if (this.state.mode === 'legacy') {
          this.state.stats.toolCalls++;
          this.changed();
        }
        this.push(describeTool('Bash', { command: maskedCut(commandText(rec(payload.action)?.command)) }), {
          key: callId,
          tool: 'Bash',
          callId,
        });
        return;
      }
      case 'function_call_output':
      case 'custom_tool_call_output': {
        const callId = str(payload.call_id);
        const name = callId ? this.state.pending.get(callId) : undefined;
        if (callId) this.state.pending.delete(callId);
        // The reply to request_user_input (in both formats; the completed item does not exist for it).
        if (callId && this.answer(callId)) return;
        if (this.paginated()) return;
        // Legacy: the result of a command (the completed item does not exist in that format).
        if (!name || !/^(shell|shell_command|local_shell|exec_command|container\.exec)$/.test(name)) return;
        const out = outputOf(payload.output);
        if (out.exitCode !== undefined && out.exitCode !== 0) {
          this.push(SPECIAL.error('Bash', firstLine(out.text)), {
            key: `${callId}:e`,
            tool: 'Bash',
            current: this.state.current?.callId === callId,
          });
        }
        this.progress();
        return;
      }
      case 'web_search_call':
        if (this.paginated()) return;
        this.push(describeTool('WebSearch', { query: maskedText(rec(payload.action)?.query) }), { tool: 'WebSearch' });
        return;
      case 'agent_message': {
        // Multiagent v2: the 1st message addressed to a subagent (recipient /root/<task>; it stays in its rollout) is the task the parent
        // sent and becomes the title (it is not a prompt). At the root (recipient /root) these are the children's results.
        const recipient = str(payload.recipient);
        const text = firstText(payload.content);
        if (this.state.title !== undefined || !text || !recipient || !/^\/root\/./.test(recipient)) return;
        const task = messageTask(text);
        if (!task) return;
        this.state.title = titleText(task);
        this.changed();
        return;
      }
      default:
        return;
    }
  }
}

/**
 * A line that does not belong to this thread: a session_meta after the first (the fork of a subagent copies the parent's one right after the header;
 * a resume repeats the thread's own) or the history inherited from the parent (ordinal below subagent_history_start_ordinal).
 * It generates no activity, signal, title, number or time.
 */
function notOwnLine(state: CodexState, record: Rec): boolean {
  if (!state.meta) return false;
  if (record.type === 'session_meta') return true;
  const start = state.meta.historyStart;
  const ordinal = num(record.ordinal);
  return start !== undefined && ordinal !== undefined && ordinal < start;
}

/** Interprets one line of the rollout. Invalid, unknown or inherited lines (notOwnLine) generate nothing. */
export function parseRolloutLine(state: CodexState, raw: string, ctx: CodexParseContext): CodexLineResult {
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    return { activities: [], signals: [], changed: false, at: ctx.now };
  }
  const record = rec(j);
  if (!record) return { activities: [], signals: [], changed: false, at: ctx.now };
  const timestamp = toMs(record.timestamp);
  if (notOwnLine(state, record)) return { activities: [], signals: [], changed: false, at: timestamp ?? ctx.now };
  if (timestamp !== undefined) {
    if (state.firstAt === undefined || timestamp < state.firstAt) state.firstAt = timestamp;
    if (state.lastAt === undefined || timestamp > state.lastAt) state.lastAt = timestamp;
  }
  const parser = new RolloutLineParser(state, ctx, record, timestamp ?? ctx.now);
  try {
    parser.run();
  } catch {
    // line too strange: keeps what has already come out of it
  }
  return parser.out;
}

/** The session_meta of a line (the first one of the rollout), or undefined. */
export function metaFromLine(raw: string): RolloutMeta | undefined {
  try {
    const j = rec(JSON.parse(raw));
    const payload = rec(j?.payload);
    return j?.type === 'session_meta' && payload ? parseSessionMeta(payload, toMs(j.timestamp)) : undefined;
  } catch {
    return undefined;
  }
}
