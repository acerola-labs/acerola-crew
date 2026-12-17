// Top of the agent view: avatar, name, role, character editor, account line, room link, title and the "left the office" note.
import type { UiContext } from '../context.type';
import { createAvatarPlaceholder, updateAvatar } from '../avatar.component';
import { CharacterEditor } from '../character/editor.component';
import type { AgentRef, AgentViewData } from './drawer.type';
import { h, setHidden, setStyleVar, setText, setTitle, setVariant } from '../dom.component';
import { roleLabel } from '../model.module';
import { createProviderTag, createAccountChip, updateAccountChip, updateProviderTag } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** The e-mail (Claude Code) or, on Codex (no e-mail), the plan. */
function accountSubtitle(account: AgentViewData['account'], codex: boolean): string {
  const email = account?.email;
  if (email !== undefined) return email;
  return codex && account?.plan ? tr('plano {0}', [account.plan]) : '';
}

/** The hero block of the agent view. */
export class AgentHero {
  /** The nodes the view places, in order: hero row, character editor, title and the "gone" note. */
  readonly nodes: HTMLElement[];
  /** The character appearance editor. */
  readonly character: CharacterEditor;
  private readonly avatar = createAvatarPlaceholder('lg');
  private readonly name = h('h2', { class: 'ui-hero__name' });
  private readonly role = h('span', { class: 'ui-role' });
  private readonly title = h('p', { class: 'ui-hero__title' });
  private readonly accountChip = createAccountChip('md');
  private readonly accountName = h('span', { class: 'ui-hero__acc-name' });
  private readonly accountProvider = createProviderTag('ui-prov--xs');
  private readonly accountEmail = h('span', { class: 'ui-hero__acc-email' });
  private readonly roomName = h('span');
  private readonly roomButton: HTMLButtonElement;
  private readonly gone = h('p', { class: 'ui-gone', text: tr('Este agente já saiu do escritório.'), hidden: true });

  constructor(ctx: UiContext, selected: AgentRef) {
    this.roomButton = h(
      'button',
      {
        class: 'ui-room-link',
        type: 'button',
        on: {
          click: () => {
            const agent = selected.agent();
            if (agent) ctx.select({ type: 'room', id: agent.roomId }, { focus: true });
          },
        },
      },
      this.roomName,
    );
    this.character = new CharacterEditor(ctx);
    const text = h(
      'div',
      { class: 'ui-hero__text' },
      h('div', { class: 'ui-hero__line' }, this.name, this.character.button, this.role),
      h('div', { class: 'ui-hero__acc' }, this.accountChip, this.accountName, this.accountProvider, this.accountEmail),
      h('div', { class: 'ui-hero__where' }, h('span', { class: 'ui-muted', text: tr('Sala') }), this.roomButton),
    );
    this.nodes = [h('div', { class: 'ui-hero' }, this.avatar, text), this.character.el, this.title, this.gone];
  }

  /** Redraws the hero for the agent. */
  render(data: AgentViewData): void {
    const { agent, live, account, room, provider, codex } = data;
    updateAvatar(this.avatar, agent, 'lg');
    setStyleVar(this.avatar, '--acc', account?.color ?? 'var(--muted-foreground)');
    setText(this.name, agent.name);
    this.character.render(agent, !!live);
    setText(this.role, roleLabel(agent));
    setVariant(this.role, 'ui-role--', agent.kind);
    setText(this.title, agent.title ?? '');
    setHidden(this.title, !agent.title);
    setTitle(this.title, agent.title ?? '');
    updateAccountChip(this.accountChip, account, agent.account, agent.provider);
    setText(this.accountName, account?.name ?? agent.account);
    updateProviderTag(this.accountProvider, provider, account?.name ?? '');
    // E-mail (Claude Code) or, on Codex (no e-mail), the plan.
    const accountSub = accountSubtitle(account, codex);
    setText(this.accountEmail, accountSub);
    setHidden(this.accountEmail, !accountSub);
    setText(this.roomName, room?.name ?? agent.roomId);
    setTitle(this.roomButton, room ? tr('{0}\nClique para ver a sala', [room.path]) : '');
    setHidden(this.gone, !!live);
  }
}
