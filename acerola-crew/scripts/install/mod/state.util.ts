// What an account has of Crew in Claude Code, read from `claude plugin list --json` and `claude plugin marketplace list --json`.
import { tr } from '../../../shared/i18n.module';
import { asRecord, nonEmptyString } from '../json-record.util';
import { cliMessage, parseJsonOutput } from '../claude-output.util';
import type { ClaudeRunner } from '../claude-cli.service';
import { MARKETPLACE, PLUGIN_SCOPE } from './plugins.config';

/** A plugin installation, as `claude plugin list --json` shows it (only what we use). */
export interface PluginInfo {
  id: string;
  version?: string;
  scope?: string;
  enabled: boolean;
  /** Folder it loads from, when read in place from a local marketplace (Claude Code 2.1.289+). */
  readFromFolder?: string;
  /** Manifest version in that folder (it may be newer than the registered one). */
  folderVersion?: string;
  errors: string[];
}

/** A marketplace, as `claude plugin marketplace list --json` shows it. */
export interface MarketplaceInfo {
  name: string;
  source?: string;
  /** Folder (directory or local file marketplaces). */
  path?: string;
}

/** What an account has of Crew in Claude Code. */
export interface AccountState {
  marketplace?: MarketplaceInfo;
  plugins: PluginInfo[];
}

/** One installed plugin from its JSON entry; an entry without an id is dropped. */
function parsePluginInfo(item: unknown): PluginInfo | undefined {
  const entry = asRecord(item);
  const id = nonEmptyString(entry?.id);
  if (!entry || !id) return undefined;
  return {
    id,
    version: nonEmptyString(entry.version),
    scope: nonEmptyString(entry.scope),
    enabled: entry.enabled !== false,
    readFromFolder: nonEmptyString(entry.readFromFolder),
    folderVersion: nonEmptyString(entry.folderVersion),
    errors: Array.isArray(entry.errors) ? entry.errors.filter((error): error is string => typeof error === 'string') : [],
  };
}

/** The list of installed plugins; accepts the array or the object of `--available` ({installed: [...]}). */
export function parsePluginList(stdout: string): PluginInfo[] | undefined {
  const raw = parseJsonOutput(stdout);
  const installed = asRecord(raw)?.installed;
  const list = Array.isArray(raw) ? raw : Array.isArray(installed) ? (installed as unknown[]) : undefined;
  if (!list) return undefined;
  return list.map(parsePluginInfo).filter((plugin): plugin is PluginInfo => plugin !== undefined);
}

/** The folder of a marketplace entry: its `path`, or the install location of a directory marketplace. */
function marketplacePath(entry: Record<string, unknown>): string | undefined {
  if (typeof entry.path === 'string') return entry.path;
  return typeof entry.installLocation === 'string' && entry.source === 'directory' ? entry.installLocation : undefined;
}

/** One marketplace from its JSON entry; an entry without a name is dropped. */
function parseMarketplaceInfo(item: unknown): MarketplaceInfo | undefined {
  const entry = asRecord(item);
  if (!entry || typeof entry.name !== 'string') return undefined;
  const marketplace: MarketplaceInfo = { name: entry.name };
  if (typeof entry.source === 'string') marketplace.source = entry.source;
  const path = marketplacePath(entry);
  if (path) marketplace.path = path;
  return marketplace;
}

/** The list of marketplaces (undefined when the output is not a list). */
export function parseMarketplaceList(stdout: string): MarketplaceInfo[] | undefined {
  const raw = parseJsonOutput(stdout);
  if (!Array.isArray(raw)) return undefined;
  return raw.map(parseMarketplaceInfo).filter((marketplace): marketplace is MarketplaceInfo => marketplace !== undefined);
}

/** The installation of `id` in the user scope (the only one this script manages). */
export function userInstall(state: AccountState, id: string): PluginInfo | undefined {
  return state.plugins.find((plugin) => plugin.id === id && (plugin.scope === PLUGIN_SCOPE || plugin.scope === undefined));
}

/** Marketplace and plugins of an account, through the CLI (or the reason it could not). */
export function readAccountState(claude: ClaudeRunner, env: NodeJS.ProcessEnv): AccountState | { error: string } {
  const marketResult = claude(['plugin', 'marketplace', 'list', '--json'], env);
  if (marketResult.error || marketResult.code !== 0)
    return { error: tr('não consegui listar os marketplaces ({0})', [cliMessage(marketResult)]) };
  const markets = parseMarketplaceList(marketResult.stdout);
  if (!markets) return { error: tr('não entendi a lista de marketplaces do Claude Code') };
  const pluginResult = claude(['plugin', 'list', '--json'], env);
  if (pluginResult.error || pluginResult.code !== 0)
    return { error: tr('não consegui listar os plugins ({0})', [cliMessage(pluginResult)]) };
  const plugins = parsePluginList(pluginResult.stdout);
  if (!plugins) return { error: tr('não entendi a lista de plugins do Claude Code') };
  return { marketplace: markets.find((market) => market.name === MARKETPLACE), plugins };
}
