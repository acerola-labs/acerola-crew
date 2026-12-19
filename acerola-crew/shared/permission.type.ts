// Protocol types of answering through the office: permission requests, their plain-language explanation, the AskUserQuestion
// answers and the decisions the page sends back. Pure code: no Node or DOM APIs.
import type { AskQuestion, Provider } from './agent.type';
import type { TerminalInputKind } from './terminal.type';

/** The "always allow" rule Claude Code suggests for a request (the hook's permission_suggestions). */
export interface PermissionSuggestionInfo {
  /** Position in the list the hook received: it is what comes back in the decision (the hook applies the original suggestion). */
  index: number;
  /** Rules in the Claude Code permissions format, e.g. "Bash(npm test:*)". */
  rules: string[];
  /** Where the rule is stored: 'session', 'localSettings', 'projectSettings' or 'userSettings'. */
  destination: string;
}

/** Risk of approving a request, for someone who is not a programmer (shared/explain.module.ts). Values stay in PT: low, medium, high. */
export type PlainRisk = 'baixo' | 'medio' | 'alto';

/**
 * Plain-language explanation of a permission request (shared/explain.module.ts): what the agent wants to do and where, in
 * words (never just the raw path), the risk of approving and why. Built without an AI model; CREW_EXPLICAR=claude refines
 * `what` with the local Claude Code (server/permissions/explain-claude.ts), without changing the risk.
 */
export interface PlainExplanation {
  /** "The agent wants to write the file estado.json in Claude Code's internal notebook (~/.claude)." (in PT) */
  what: string;
  /** "Low risk: it does not touch your projects." (in PT) */
  why?: string;
  risk: PlainRisk;
  /** "Right before, the agent was: running tests." (in PT) */
  context?: string;
  /** `what` was refined by the local Claude Code (CREW_EXPLICAR=claude). */
  refined?: boolean;
}

/** Decision of an app-server approval request of Codex ('parallel' requests). */
export type CodexDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel';

/**
 * Pending permission request that can be answered through Crew: the Claude Code PermissionRequest hook
 * (mod/crew-permissoes/hooks/permission-hook.mjs) registers it and waits for the decision. It only exists with a local bind
 * (the same lock as the terminal) and with some Crew page open.
 * In the snapshot it goes without `input` (the full arguments only come out through GET /api/permissions/:id, with local
 * access); the fake demo requests already come with it.
 */
export interface PermissionRequestInfo {
  id: string;
  /** Tool of whoever asked; absent = 'claude'. */
  provider?: Provider;
  /** Raw name of the tool (e.g. "Bash", "Edit", "mcp__github__create_issue"). */
  tool: string;
  /** Title in the Claude Code style: "Bash(npm test)", "Edit(src/app.ts)". Masked and cut. */
  title: string;
  /** PT-BR summary (e.g. "Running the tests") and the activity icon. */
  text: string;
  icon: string;
  /** Arguments (command, diff, JSON...), masked and truncated. */
  input?: string;
  inputKind?: TerminalInputKind;
  /** Request from a subagent that Crew does not show yet: its type (e.g. "Explore"). */
  subagent?: string;
  /** Plain-language explanation (what, where, risk). Absent on AskUserQuestion questions. */
  plain?: PlainExplanation;
  /** "Always allow" rules that can be applied together with the approval. */
  suggestions?: PermissionSuggestionInfo[];
  /**
   * AskUserQuestion request: the questions, to answer through the office (`answer` decision). It also goes in the snapshot
   * (without them the card has nothing to show).
   */
  questions?: AskQuestion[];
  /** Other requests from the same agent waiting after this one. */
  queued?: number;
  createdAt: number;
  /** When the hook gives up waiting and the request only counts in the terminal. */
  expiresAt: number;
  /** 'parallel' = request from the app-server channel (the 1st answer counts, office or terminal); absent = as today. */
  mode?: 'blocking' | 'parallel';
  /** Decisions the channel offers ('parallel' only). */
  decisions?: CodexDecision[];
}

/**
 * Answer to an AskUserQuestion question, by POSITION (AskQuestion.index and the options' `index`): the hook swaps the
 * positions for the original texts it received from Claude Code (the page only sees the masked and cut texts).
 */
export interface PermissionAnswer {
  /** AskQuestion.index. */
  question: number;
  /** Positions of the chosen options (just one without multiSelect). */
  options?: number[];
  /** Free text ("Other"). Without multiSelect, it counts in place of an option. */
  other?: string;
}

/** Body of POST /api/permissions/:id/decision (from the page). */
export interface PermissionDecision {
  /**
   * allow = approve; deny = refuse; terminal = hand the request back to the terminal (the hook exits without deciding);
   * answer = answer the questions of an AskUserQuestion (`answers`).
   */
  behavior: 'allow' | 'deny' | 'terminal' | 'answer';
  /** Refusal: reason passed to the agent. */
  message?: string;
  /** Refusal: interrupts the agent (it stops and waits for you). */
  interrupt?: boolean;
  /** Approval: applies together the suggestion at this position (PermissionSuggestionInfo.index). */
  suggestion?: number;
  /** Answer (`answer`): one per question of the request. */
  answers?: PermissionAnswer[];
  /** Approval: holds for the whole session (acceptForSession). */
  forSession?: boolean;
}
