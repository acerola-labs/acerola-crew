// Pure plans of the mod installer: which `claude plugin ...` calls an install or removal needs for an account, given what it
// already has, and how to check afterwards that the install did what it should.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { tr } from '../../shared/i18n.module';
import { userInstall, type AccountState, type MarketplaceInfo, type PluginInfo } from './mod-state.util';
import { MARKETPLACE, MESSAGES_PLUGIN, MOD_PLUGIN, PERMISSIONS_PLUGIN, PLUGINS, PLUGIN_SCOPE, shortName } from './mod-plugins.config';

/** One call to the CLI, with the sentence that tells what it does. */
export interface CliStep {
  args: string[];
  /** "crew: instalado" (becomes ✓, ~ or ✗ in the output). */
  message: string;
  /** Plugin that depends on this step (it failed = it does not count as installed). */
  plugin?: string;
  /** If it fails, the following install steps run anyway (the failure still counts at the end). */
  keepGoing?: boolean;
}

/** Item of the plan, in output order: a CLI call or something that is already right (it becomes "="). */
export type PlanItem = CliStep | { unchanged: string };

/** What an install or removal will do for an account. */
export interface InstallPlan {
  items: PlanItem[];
  /** Warnings that do not stop the install. */
  notes: string[];
  /** Plugins that stay installed if every step goes well. */
  plugins: string[];
}

/** Only the CLI calls of a plan. */
export function cliSteps(plan: InstallPlan): CliStep[] {
  return plan.items.filter((item): item is CliStep => 'args' in item);
}

/** What planInstall needs to know. */
export interface PlanOptions {
  /** Repository root (where .claude-plugin/marketplace.json is). */
  root: string;
  /** Version of package.json (= version of the plugins). */
  version: string;
  /** Install the permissions plugin too. */
  permissions: boolean;
  /** Install the messages plugin too. */
  messages: boolean;
  /** Compares folders (default: real path). */
  sameDir?: (first: string, second: string) => boolean;
}

/** The same folder, resolving symlinks when possible. */
export function sameDir(first: string, second: string): boolean {
  if (resolve(first) === resolve(second)) return true;
  const real = (path: string): string => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  };
  return real(first) === real(second);
}

/** A step that runs `claude plugin <verb> <id> --scope user`. */
function pluginStep(verb: string, id: string, message: string): CliStep {
  return { args: ['plugin', verb, id, '--scope', PLUGIN_SCOPE], message, plugin: id };
}

/** The step that brings the marketplace to this folder: add it, reread its catalog, or repoint it. */
function marketplaceStep(
  marketplace: MarketplaceInfo | undefined,
  options: PlanOptions,
  same: (first: string, second: string) => boolean,
): CliStep {
  if (!marketplace)
    return { args: ['plugin', 'marketplace', 'add', options.root], message: tr('marketplace {0}: adicionado (esta pasta)', [MARKETPLACE]) };
  if (marketplace.path && same(marketplace.path, options.root)) {
    return {
      args: ['plugin', 'marketplace', 'update', MARKETPLACE],
      message: tr('marketplace {0}: catálogo relido desta pasta', [MARKETPLACE]),
    };
  }
  // Another folder (Crew moved) or another origin: the add with the same key only swaps the origin and keeps the installed plugins.
  return {
    args: ['plugin', 'marketplace', 'add', options.root],
    message: tr('marketplace {0}: passou a apontar para esta pasta (antes: {1})', [
      MARKETPLACE,
      marketplace.path ?? marketplace.source ?? tr('outra origem'),
    ]),
  };
}

/** The update step for a plugin whose registered version differs from the repository's. */
function updateStep(current: PluginInfo, version: string): CliStep {
  return pluginStep('update', current.id, tr('{0}: atualizado de {1} para {2}', [shortName(current.id), current.version ?? '?', version]));
}

/** What to do about one wanted plugin: install, re-enable and/or update it, or note it is already right. */
function stepsForWantedPlugin(current: PluginInfo | undefined, id: string, version: string): PlanItem[] {
  const name = shortName(id);
  if (!current) return [pluginStep('install', id, tr('{0}: instalado', [name]))];
  const items: PlanItem[] = [];
  if (!current.enabled) items.push(pluginStep('enable', id, tr('{0}: religado (estava desligado)', [name])));
  if (current.version !== version) items.push(updateStep(current, version));
  return items.length ? items : [{ unchanged: tr('{0}: já instalado na versão {1}', [name, version]) }];
}

/** The plugins this install wants, in order. */
function wantedPlugins(options: PlanOptions): string[] {
  return [MOD_PLUGIN, ...(options.permissions ? [PERMISSIONS_PLUGIN] : []), ...(options.messages ? [MESSAGES_PLUGIN] : [])];
}

/** The optional plugins the user left out and the flag that left them out. */
function leftOutPlugins(options: PlanOptions): Array<[id: string, flag: string]> {
  const left: Array<[id: string, flag: string]> = [];
  if (!options.permissions) left.push([PERMISSIONS_PLUGIN, '--sem-permissoes']);
  if (!options.messages) left.push([MESSAGES_PLUGIN, '--sem-mensagens']);
  return left;
}

/**
 * Install steps for an account, from what it already has. The marketplace is added (or, if it exists, has its catalog read
 * again; if it pointed to another folder, it now points to this one). Each plugin is installed, turned on again (if it was
 * off) or updated (if the registered version differs from the one in package.json).
 */
export function planInstall(state: AccountState, options: PlanOptions): InstallPlan {
  const same = options.sameDir ?? sameDir;
  const plan: InstallPlan = { items: [marketplaceStep(state.marketplace, options, same)], notes: [], plugins: [] };
  for (const id of wantedPlugins(options)) {
    const current = userInstall(state, id);
    plan.items.push(...stepsForWantedPlugin(current, id, options.version));
    plan.plugins.push(id);
  }
  // With --sem-permissoes (or --sem-mensagens), one of these plugins already installed stays (and follows the mod's version).
  for (const [id, flag] of leftOutPlugins(options)) {
    const current = userInstall(state, id);
    if (!current) continue;
    if (current.version !== options.version) plan.items.push(updateStep(current, options.version));
    plan.plugins.push(id);
    plan.notes.push(
      tr('{0} já estava instalado e continua ({1} não o remove; para tirar: claude plugin uninstall {2})', [shortName(id), flag, id]),
    );
  }
  return plan;
}

/**
 * Removal steps: the user-scope plugins and the marketplace, only what exists. (Removing the marketplace would already
 * uninstall what came from it, but one step per plugin makes it clear, in the output, what went away.)
 */
export function planUninstall(state: AccountState): InstallPlan {
  const plan: InstallPlan = { items: [], notes: [], plugins: [] };
  for (const id of PLUGINS) {
    const name = shortName(id);
    if (userInstall(state, id)) plan.items.push(pluginStep('uninstall', id, tr('{0}: removido', [name])));
    else plan.items.push({ unchanged: tr('{0}: não estava instalado', [name]) });
  }
  if (state.marketplace)
    plan.items.push({ args: ['plugin', 'marketplace', 'remove', MARKETPLACE], message: tr('marketplace {0}: removido', [MARKETPLACE]) });
  else plan.items.push({ unchanged: tr('marketplace {0}: não estava adicionado', [MARKETPLACE]) });
  return plan;
}

/** What is wrong with one plugin after the steps (nothing wrong = no lines). */
function problemsOf(plugin: PluginInfo | undefined, id: string, version: string): string[] {
  const name = shortName(id);
  const problems: string[] = [];
  if (!plugin) problems.push(tr('{0}: não aparece instalado na lista do Claude Code', [name]));
  else if (!plugin.enabled) problems.push(tr('{0}: instalado, mas desligado (claude plugin enable {1})', [name, id]));
  else if (plugin.version !== version) {
    problems.push(
      tr('{0}: o Claude Code registra a versão {1}, não a {2} (o manifesto em mod/ está com outra versão?)', [
        name,
        plugin.version ?? '?',
        version,
      ]),
    );
  }
  if (plugin?.errors.length) problems.push(`${name}: ${plugin.errors.join('; ')}`);
  return problems;
}

/** Differences between what should have stayed installed and what Claude Code registers after the steps. */
export function verifyInstall(after: AccountState, plugins: string[], version: string): string[] {
  return plugins.flatMap((id) => problemsOf(userInstall(after, id), id, version));
}
