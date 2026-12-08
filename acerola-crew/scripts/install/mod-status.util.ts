// The status lines of one account for the mod installer: marketplace, plugins and the last usage the mod captured.
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tr } from '../../shared/i18n.module';
import { formatAge, tildify, usageDirOf, type Settings } from './settings-file.util';
import type { JsonRecord } from './json-record.util';
import type { AccountState, PluginInfo } from './mod-state.util';
import { sameDir } from './mod-plan.util';
import { MARKETPLACE, PLUGINS, PLUGIN_SCOPE, shortName } from './mod-plugins.config';

/** What describeStatus needs to compare with. */
export interface StatusOptions {
  root: string;
  version: string;
  home: string;
  sameDir?: (first: string, second: string) => boolean;
}

/** The line about the marketplace: missing, this folder, or another origin. */
function marketplaceLine(state: AccountState, options: StatusOptions): string {
  const same = options.sameDir ?? sameDir;
  const marketplace = state.marketplace;
  if (!marketplace) return tr('marketplace {0}: não adicionado', [MARKETPLACE]);
  if (marketplace.path && same(marketplace.path, options.root)) return tr('marketplace {0}: esta pasta', [MARKETPLACE]);
  const where = marketplace.path ? tildify(marketplace.path, options.home) : (marketplace.source ?? '?');
  return tr('marketplace {0}: outra origem ({1}); npm run mod:install aponta para esta pasta', [MARKETPLACE, where]);
}

/** The line of one installed plugin: scope, on/off, version, where it loads from and its errors. */
function pluginLine(plugin: PluginInfo, options: StatusOptions): string {
  const scope = plugin.scope && plugin.scope !== PLUGIN_SCOPE ? tr(' (escopo {0})', [plugin.scope]) : '';
  const outdated = plugin.version === options.version ? '' : tr(' (esta pasta: {0}; npm run mod:install atualiza)', [options.version]);
  const parts = [
    tr('instalado{0}', [scope]),
    plugin.enabled ? tr('ligado') : tr('desligado'),
    tr('versão {0}{1}', [plugin.version ?? '?', outdated]),
  ];
  if (plugin.folderVersion && plugin.folderVersion !== plugin.version) {
    parts.push(tr('carrega {0} de {1}', [plugin.folderVersion, tildify(plugin.readFromFolder ?? '?', options.home)]));
  }
  if (plugin.errors.length) parts.push(`erro: ${plugin.errors.join('; ')}`);
  return `${shortName(plugin.id)}: ${parts.join(', ')}`;
}

/** The lines of one Crew plugin: one per installation, or a single "not installed". */
function pluginLines(state: AccountState, id: string, options: StatusOptions): string[] {
  const installs = state.plugins.filter((plugin) => plugin.id === id);
  if (!installs.length) return [tr('{0}: não instalado', [shortName(id)])];
  return installs.map((plugin) => pluginLine(plugin, options));
}

/** Lines of the status of an account (without the header). */
export function describeStatus(state: AccountState, settings: Settings, options: StatusOptions): string[] {
  const lines = [marketplaceLine(state, options), ...PLUGINS.flatMap((id) => pluginLines(state, id, options))];
  if (settings.disableAllHooks === true)
    lines.push(tr('! disableAllHooks está ligado no settings.json desta conta: nenhum mod (nem hook) roda'));
  return lines;
}

/** Last usage captured by the mod for an account, for the status. */
export function lastCapture(dir: string, env: NodeJS.ProcessEnv, home: string, now: Date): string {
  const file = join(usageDirOf(env, home), `${basename(dir)}.json`);
  try {
    const json = JSON.parse(readFileSync(file, 'utf8')) as JsonRecord;
    const capturedAt = typeof json.fetchedAt === 'number' ? json.fetchedAt : statSync(file).mtimeMs;
    return tr('último uso capturado há {0} ({1})', [formatAge(now.getTime() - capturedAt), tr('pelo mod')]);
  } catch {
    return tr('nenhum uso capturado ainda (chega depois da próxima resposta numa sessão aberta desta conta)');
  }
}
