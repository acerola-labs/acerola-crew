// Subagent files of a session:
//   <project>/<sessionId>/subagents/agent-<agentId>.jsonl (+ .meta.json)
//   <project>/<sessionId>/subagents/workflows/<runId>/agent-<agentId>.jsonl (+ .meta.json, journal.jsonl)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '../../shared/i18n.module';

/** A subagent transcript file found on disk, with its meta file path and the workflow run that owns it. */
export interface SubagentFile {
  agentId: string;
  path: string;
  metaPath: string;
  /** Workflow run that owns the subagent (folder subagents/workflows/<runId>/). */
  runId?: string;
}

/** The subagent's .meta.json: role, description, spawn info and whether it has finished. */
export interface SubagentMeta {
  agentType?: string;
  description?: string;
  toolUseId?: string;
  spawnDepth?: number;
  requestShape?: string;
  workflowPhase?: string;
  /** Claude Code writes "finished": true when the subagent stops; it disappears when it is resumed (SendMessage). */
  finished?: boolean;
  /** 'in_process_teammate' = team member: stays idle between tasks instead of concluding. */
  taskKind?: string;
}

/** No write for 5 s after an end_turn: concluded. */
export const END_TURN_QUIET_MS = 5_000;
/** No write for 120 s: concluded (or stuck). */
export const IDLE_TIMEOUT_MS = 120_000;
/** With a tool in progress (e.g. long command), waits longer before giving up. */
export const PENDING_TOOL_TIMEOUT_MS = 600_000;
/** At boot, only subagents written in the last 90 s get in. */
export const BOOT_RECENT_MS = 90_000;

const AGENT_FILE = /^agent-([\w-]+)\.jsonl$/;

/** Session data folder (sibling of the transcript <sessionId>.jsonl). */
export function sessionDirOf(transcriptPath: string): string {
  return transcriptPath.replace(/\.jsonl$/, '');
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** Lists the subagent transcript files of a session, including those of its workflow runs. */
export function listSubagentFiles(sessionDir: string): SubagentFile[] {
  const out: SubagentFile[] = [];
  const base = join(sessionDir, 'subagents');
  const collect = (dir: string, runId?: string) => {
    for (const name of listDir(dir)) {
      const match = AGENT_FILE.exec(name);
      if (!match) continue;
      const file: SubagentFile = { agentId: match[1], path: join(dir, name), metaPath: join(dir, `agent-${match[1]}.meta.json`) };
      if (runId) file.runId = runId;
      out.push(file);
    }
  };
  collect(base);
  for (const runId of listDir(join(base, 'workflows'))) collect(join(base, 'workflows', runId), runId);
  return out;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** `{ [key]: value }` when the value is present, an empty object otherwise (to spread into an object literal). */
function optionalField<K extends keyof SubagentMeta>(key: K, value: SubagentMeta[K] | undefined): Partial<SubagentMeta> {
  return value ? { [key]: value } : {};
}

/** Parses the text of a subagent's .meta.json; undefined when it is not valid JSON. */
export function parseSubagentMeta(raw: string): SubagentMeta | undefined {
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    if (!j || typeof j !== 'object') return undefined;
    return {
      ...optionalField('agentType', str(j.agentType)),
      ...optionalField('description', str(j.description)),
      ...optionalField('toolUseId', str(j.toolUseId)),
      ...(typeof j.spawnDepth === 'number' ? { spawnDepth: j.spawnDepth } : {}),
      ...optionalField('requestShape', str(j.requestShape)),
      ...optionalField('workflowPhase', str(j.workflowPhase)),
      ...(j.finished === true ? { finished: true } : {}),
      ...optionalField('taskKind', str(j.taskKind)),
    };
  } catch {
    return undefined;
  }
}

/** Reads and parses a subagent's .meta.json file; undefined when it is missing or unreadable. */
export function readSubagentMeta(metaPath: string): SubagentMeta | undefined {
  try {
    return parseSubagentMeta(readFileSync(metaPath, 'utf8'));
  } catch {
    return undefined;
  }
}

/** Team member (Agent with `name` in a team): lives until shutdown or the end of the session. */
export function isTeammate(meta: SubagentMeta | undefined): boolean {
  return meta?.taskKind === 'in_process_teammate';
}

/** One agent of a workflow run, as the run's journal describes it. */
export interface JournalAgent {
  label?: string;
  done: boolean;
}

const JOURNAL_DONE = /^(completed?|finished|done|failed|errored|error|killed|cancell?ed|stopped|succeeded|result)$/i;

/** journal.jsonl of a workflow: label of each agent and which ones have finished. */
export function parseJournal(text: string): Map<string, JournalAgent> {
  const out = new Map<string, JournalAgent>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const agentId = str(j.agentId);
    const type = str(j.type);
    if (!agentId || !type) continue;
    const cur = out.get(agentId) ?? { done: false };
    const label = str(j.label);
    if (label) cur.label = label;
    if (JOURNAL_DONE.test(type)) cur.done = true;
    out.set(agentId, cur);
  }
  return out;
}

/** Internal type of the workflow subagents: not a type chosen by whoever called. */
const WORKFLOW_TYPE = 'workflow-subagent';

/** Role shown for the subagent. */
export function subagentRole(meta: SubagentMeta | undefined, spawnType?: string): string {
  const resolvedType = meta?.agentType ?? spawnType;
  if (!resolvedType) return tr('Subagente');
  if (resolvedType === WORKFLOW_TYPE) return 'Workflow';
  return resolvedType;
}

/** Type chosen by whoever called ("code-reviewer"), or undefined when the call did not give one. */
export function subagentTypeOf(meta: SubagentMeta | undefined, spawnType?: string): string | undefined {
  const resolvedType = meta?.agentType ?? spawnType;
  return !resolvedType || resolvedType === WORKFLOW_TYPE ? undefined : resolvedType;
}

/** What is known about a subagent when checking whether it has gone idle. */
export interface IdleCheck {
  now: number;
  lastWriteAt: number;
  /** The subagent's last message ended with end_turn. */
  ended: boolean;
  /** There is a tool called with no result yet. */
  pendingTool: boolean;
}

/** Conclusion by inactivity: end_turn + 5 s of silence, or prolonged silence. */
export function concludedByIdle(check: IdleCheck): boolean {
  const quiet = check.now - check.lastWriteAt;
  if (check.ended && !check.pendingTool && quiet >= END_TURN_QUIET_MS) return true;
  return quiet >= (check.pendingTool ? PENDING_TOOL_TIMEOUT_MS : IDLE_TIMEOUT_MS);
}
