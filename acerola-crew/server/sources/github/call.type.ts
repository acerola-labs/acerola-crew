// The shape of a git/gh call that can turn into a GitHub event.

/** Git/gh operations that can turn into an event. */
export type Op = 'push' | 'pr_create' | 'pr_merge' | 'pr_checks' | 'run_watch' | 'run_view' | 'release_create';

/** Call kept until its result arrives. */
export interface GitHubCall {
  /** Tool name (Bash or mcp__…). */
  tool: string;
  /** Operations: the ones of the command (Bash) or of the tool (MCP). */
  ops: Op[];
  /** PR from the arguments (gh pr merge 12, gh pr checks 12) or from the MCP call. */
  number?: number;
  /** "owner/repo" from -R/--repo or from the MCP call. */
  repo?: string;
  /** Branch from the MCP arguments (push_files). */
  branch?: string;
  /** git push --dry-run / --delete: does not send commits. */
  noPush?: boolean;
  /** gh pr merge --auto: only schedules the merge. */
  auto?: boolean;
  /** gh release create --draft: draft, does not publish. */
  draft?: boolean;
  /** gh run watch --exit-status: the exit code says whether the CI passed. */
  exitStatus?: boolean;
  /** The command's exit code is the one of gh CI (last command, no pipe after it). */
  ciExit?: boolean;
  /** Launched in the background: the outcome arrives in the completion notification. */
  background?: boolean;
}
