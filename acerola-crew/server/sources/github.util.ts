// GitHub events read from the transcripts — no token and no network (works in Docker, which only mounts the
// transcripts): PR opened or merged, push, CI (failed/passed) and release. They come from the tool calls
// (Bash with gh/git, GitHub MCP) and from their results:
// - Claude Code itself records in `toolUseResult.gitOperation` what a Bash call did on git/GitHub
//   ({pr: {number, url, action: 'created'|'merged'}, push: {branch}}): this is the preferred source;
// - without it (old versions, CI, release), the output of the commands (`gh pr create` prints the PR URL,
//   `git push` the lines "abc..def  main -> main", `gh run watch` the header "✓ main CI · 123"...);
// - background CI: the exit code of the completion notification, when it is the gh's own.
// Only success counts (no celebration for a command that failed); when in doubt, no event.
// Pure: the parser (transcript.ts) stores the calls and emits the 'github' signal. The parts live in `github/`.
export type { GitHubCall } from './github/call.type';
export { bashCall, githubCallOf } from './github/call.module';
export { detectGitHubNotification, detectGitHubResult } from './github/result.module';
export { scriptSegments } from './github/script.util';
