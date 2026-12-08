// Lay-person explanation of a permission request (the permission card in the office): what the agent wants to do, where (in
// words, never just the raw path) and the risk of approving (low, medium or high). No AI model: only rules, from the tool name
// and the arguments the PermissionRequest hook sends. Whoever uses the office is often not a programmer and needs to
// understand what they are approving; the technical name, the path and the diff stay in the technical-details section
// (client/src/ui/permission.ts).
//
// Risk rules:
// - low: reading; writing or editing inside the session's project, in the internal notebook of Claude Code (~/.claude*), of
//   Codex (~/.codex*) or of the Crew (~/.crew); running tests, build, lint and project scripts;
// - medium: a command that creates or changes things outside the project, installing a package, git commit/push/pull,
//   network access, cloud, ending programs, MCP tools that change something;
// - high: deleting (rm, git reset --hard, git clean, force push, DROP/DELETE/TRUNCATE), sudo, sending a message or e-mail to
//   someone, money, touching keys and passwords (~/.ssh, .env, credentials), downloading and running from the internet.
// Pure code (shared/): used by the server when it registers the request and by the demo mode; CREW_EXPLICAR=claude
// (server/permissions/explain-claude.ts) only refines the text on top of this and never lowers the risk.
//
// This file is the front door: each piece lives in its own module.
export { agentSays, explainCommand } from './explain-command.module';
export { describePlace, projectName } from './explain-place.module';
export { riskLabel, worstRisk } from './explain-risk.util';
export { shellSegments } from './explain-shell.module';
export { PLAIN_WHAT_MAX, PLAIN_WHY_MAX } from './explain-text.util';
export { explainForLayperson } from './explain-tool.module';
export type { ExplainContext, Place, Zone } from './explain-types.type';
