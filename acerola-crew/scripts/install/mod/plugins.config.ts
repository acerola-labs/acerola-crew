// Constants of the mod installer: the marketplace and plugin names, the scope they are installed in and the CLI timings.

/** Default port of the local Crew. */
export const DEFAULT_PORT = 4747;
/** Name of the marketplace in .claude-plugin/marketplace.json (contract with .claude/plugins). */
export const MARKETPLACE = 'crew';
/** The mod: plan usage, the "needs you" notice in the terminal and /crew. */
export const MOD_PLUGIN = `crew@${MARKETPLACE}`;
/** The PermissionRequest settings hook that answers through the office, packaged as a plugin. */
export const PERMISSIONS_PLUGIN = `crew-permissoes@${MARKETPLACE}`;
/** Messages through the office: takes to the session, as its own, the messages typed in Crew. */
export const MESSAGES_PLUGIN = `crew-mensagens@${MARKETPLACE}`;
/** The Crew plugins, in output order (status, removal, update). */
export const PLUGINS = [MOD_PLUGIN, PERMISSIONS_PLUGIN, MESSAGES_PLUGIN] as const;
/** First Claude Code (terminal) version that loads mods. */
export const MIN_CLAUDE_VERSION = '2.1.287';
/** The plugins always go to the user scope: they apply to all the projects of the account. */
export const PLUGIN_SCOPE = 'user';
/** Longest time of each CLI call (adding or updating a local folder takes a few seconds). */
export const CLI_TIMEOUT_MS = 120_000;

/** The plugin name without the marketplace (`crew-mensagens@crew` gives `crew-mensagens`). */
export function shortName(pluginId: string): string {
  return pluginId.split('@')[0];
}
