// Has a subagent finished? The answer comes from its meta file, from the signals the main transcript gave (tools, agents and runs
// that finished) and, for workflows, from the journal of the run.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseJournal, sessionDirOf, type JournalAgent, type SubagentFile, type SubagentMeta } from '../subagents.module';
import type { SessionTracker } from './tracker.type';

/** The agents of a workflow run according to its journal (cached by the size of the file); empty without a transcript or journal. */
export function journalOf(tracker: SessionTracker, runId: string): Map<string, JournalAgent> {
  if (!tracker.transcriptPath) return new Map();
  const path = join(sessionDirOf(tracker.transcriptPath), 'subagents', 'workflows', runId, 'journal.jsonl');
  let size = -1;
  try {
    size = statSync(path).size;
  } catch {
    // workflow without a journal
  }
  const cached = tracker.journals.get(runId);
  if (cached && cached.size === size) return cached.agents;
  let agents = new Map<string, JournalAgent>();
  if (size >= 0) {
    try {
      agents = parseJournal(readFileSync(path, 'utf8'));
    } catch {
      // unreadable now: try again on the next cycle
    }
  }
  tracker.journals.set(runId, { size, agents });
  return agents;
}

/** Whether the run of a workflow subagent finished: by the signals of the main transcript, or by the journal. */
function runFinished(tracker: SessionTracker, runId: string, agentId: string): boolean {
  if (tracker.finishedRuns.has(runId)) return true;
  const tool = tracker.runToTool.get(runId);
  if (tool && tracker.finishedTools.has(tool)) return true;
  return !!journalOf(tracker, runId).get(agentId)?.done;
}

/** Has the subagent finished (concluded, as far as the signals and the files say)? */
export function isSubFinished(tracker: SessionTracker, file: SubagentFile, meta: SubagentMeta | undefined): boolean {
  if (meta?.finished) return true;
  if (tracker.resumed.has(file.agentId)) return false;
  if (meta?.toolUseId && tracker.finishedTools.has(meta.toolUseId)) return true;
  if (tracker.finishedAgents.has(file.agentId)) return true;
  return !!file.runId && runFinished(tracker, file.runId, file.agentId);
}
