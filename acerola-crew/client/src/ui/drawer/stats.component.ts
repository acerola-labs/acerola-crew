// "Statistics" section of the agent view: a fixed key/value list (tools, tokens, cost, lines, model, branch, session...).
import type { AgentInfo } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { copyButton, section } from './parts.component';
import { h, setHidden, setText, setTitle } from '../dom.component';
import { createFavStar, favoriteSessionOf, updateFavStar } from '../favstar.component';
import {
  compactionsValue,
  formatDateTime,
  formatDuration,
  formatInt,
  formatTokens,
  formatUSD,
  permissionLabel,
  prettyModel,
} from '../format.module';
import { codexApprovalLabel, providerOf } from '../provider.module';
import { tr } from '../../../../shared/i18n.module';

/** The rows of the statistics list. */
type StatKey =
  | 'tools'
  | 'tokensIn'
  | 'tokensOut'
  | 'cost'
  | 'lines'
  | 'subs'
  | 'compactions'
  | 'model'
  | 'branch'
  | 'perm'
  | 'session'
  | 'start'
  | 'duration'
  | 'bg';

/** A row definition: key, label and optional custom content. */
type RowDefinition = readonly [StatKey, string, Node?];

/** Fixed key/value list: each row is created once and only has its text and visibility updated. */
class KeyValueList {
  /** The `<dl>` element. */
  readonly el: HTMLElement;
  private rows = new Map<StatKey, { term: HTMLElement; value: HTMLElement }>();

  constructor(definitions: readonly RowDefinition[]) {
    this.el = h('dl', { class: 'ui-kv ui-stats' });
    for (const [key, label, content] of definitions) {
      const term = h('dt', { text: label });
      const value = h('dd');
      if (content) value.append(content);
      this.rows.set(key, { term, value });
      this.el.append(term, value);
    }
  }

  /** Changes the row's label (e.g. "Approvals" on Codex). */
  label(key: StatKey, text: string): void {
    setText(this.rows.get(key)!.term, text);
  }

  /** Sets the row's text; `null` hides the row. */
  set(key: StatKey, value: string | null): void {
    this.show(key, value !== null);
    if (value !== null) setText(this.rows.get(key)!.value, value);
  }

  /** Shows or hides the row. */
  show(key: StatKey, visible: boolean): void {
    const row = this.rows.get(key)!;
    setHidden(row.term, !visible);
    setHidden(row.value, !visible);
  }
}

/** The permission row text: the Codex approval policy, or Claude Code's permission mode; null for a subagent. */
function permissionRowValue(agent: AgentInfo, codex: boolean): string | null {
  if (agent.kind !== 'main') return null;
  if (!codex) return permissionLabel(agent.permissionMode);
  return agent.permissionMode ? codexApprovalLabel(agent.permissionMode) : null;
}

/** The statistics section. */
export class StatsSection {
  /** The section element. */
  readonly el: HTMLElement;
  private readonly stats: KeyValueList;
  private readonly favStar = createFavStar();
  private readonly sessionValue = h('span', { class: 'ui-mono-inline' });
  private readonly linesPlus = h('span', { class: 'ui-plus' });
  private readonly linesMinus = h('span', { class: 'ui-minus' });

  constructor(
    private readonly ctx: UiContext,
    sessionId: () => string,
  ) {
    this.stats = new KeyValueList([
      ['tools', tr('Chamadas de ferramenta')],
      ['tokensIn', tr('Tokens de entrada')],
      ['tokensOut', tr('Tokens de saída')],
      ['cost', tr('Custo estimado')],
      ['lines', tr('Linhas'), h('span', { class: 'ui-lines' }, this.linesPlus, this.linesMinus)],
      ['subs', tr('Subagentes disparados')],
      ['compactions', tr('Compactações')],
      ['model', tr('Modelo')],
      ['branch', 'Branch'],
      ['perm', tr('Permissões')],
      [
        'session',
        tr('Sessão'),
        h('span', { class: 'ui-copy-row' }, this.sessionValue, this.favStar, copyButton(sessionId, tr('Copiar id da sessão'))),
      ],
      ['start', tr('Início')],
      ['duration', tr('Duração')],
      ['bg', tr('Execução')],
    ]);
    this.el = section(tr('Estatísticas'), this.stats.el).el;
  }

  /** Redraws the statistics for the agent. */
  render(agent: AgentInfo, now: number): void {
    const stats = agent.stats;
    const list = this.stats;
    list.set('tools', formatInt(stats.toolCalls));
    list.set('tokensIn', formatTokens(stats.tokensIn));
    list.set('tokensOut', formatTokens(stats.tokensOut));
    list.set('cost', stats.costUSD !== undefined ? formatUSD(stats.costUSD) : null);
    list.show('lines', stats.linesAdded !== undefined || stats.linesRemoved !== undefined);
    setText(this.linesPlus, `+${formatInt(stats.linesAdded ?? 0)}`);
    setText(this.linesMinus, `−${formatInt(stats.linesRemoved ?? 0)}`);
    list.set('subs', agent.kind === 'main' ? formatInt(stats.subagents) : null);
    list.set('compactions', compactionsValue(stats.compactions));
    list.set('model', prettyModel(agent.model));
    list.set('branch', agent.gitBranch ?? null);
    // Codex: the approval policy (when the server sends it) in place of Claude Code's permission mode.
    const codex = providerOf(agent) === 'codex';
    list.label('perm', codex ? tr('Aprovações') : tr('Permissões'));
    list.set('perm', permissionRowValue(agent, codex));
    updateFavStar(this.favStar, favoriteSessionOf(this.ctx, agent));
    setText(this.sessionValue, agent.sessionId);
    setTitle(this.sessionValue, agent.sessionId);
    list.set('start', formatDateTime(agent.startedAt));
    list.set('duration', formatDuration(now - agent.startedAt));
    list.set('bg', agent.background ? tr('Em segundo plano') : null);
  }
}
