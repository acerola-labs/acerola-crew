// Codex terminal: converts the rollout lines into TerminalEntry (prompts, replies, the raw reasoning summary, commands with
// their output, file changes, MCP calls), with secrets masked and texts truncated by the same rules as the Claude Code
// terminal (sources/terminal.ts).
//
// In the paginated format the conversation comes out of the `item_completed` lines; of the `response_item` lines only the
// tool calls and their outputs come in (the messages and the reasoning are the context sent to the model, with injected
// messages, and have a twin in item_completed). The call becomes the entry right away (command in progress; shell_command of
// migrated rollouts, which have no CommandExecution); the output and the item_completed with the same id (call_id) complete
// the SAME entry: the tool has the call's id, the result is `<id>:r`, and the first one to arrive wins (the rest falls into
// `seen`). In legacy (old threads), only the basics: user_message, agent_message, agent_reasoning and the function_call /
// function_call_output pairs. Only the 1st session_meta counts, and the inherited history of a subagent with fork
// (ordinal < historyStart) is left out.
export { createCodexTerminalParser } from './terminal/parser.module';
