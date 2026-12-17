// What the accounts' folders say about the sessions: their recorded conversations and their registry records.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Does some project folder of the account have the conversation `<session>.jsonl`? (Does not depend on how Claude Code names the folder.) */
export function conversationExists(accountDir: string, sessionId: string): boolean {
  const projects = join(accountDir, 'projects');
  let dirs: string[];
  try {
    dirs = readdirSync(projects);
  } catch {
    return false;
  }
  return dirs.some((dirName) => {
    try {
      return statSync(join(projects, dirName, `${sessionId}.jsonl`)).size > 0;
    } catch {
      return false;
    }
  });
}

/** PIDs with a record in `<account>/sessions/<pid>.json`. */
export function sessionPidsIn(accountDir: string): number[] {
  try {
    return readdirSync(join(accountDir, 'sessions')).flatMap((fileName) =>
      /^\d+\.json$/.test(fileName) ? [Number(fileName.slice(0, -5))] : [],
    );
  } catch {
    return [];
  }
}
