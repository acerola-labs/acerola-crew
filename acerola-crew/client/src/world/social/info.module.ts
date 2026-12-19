// What the interface shows about the social life of an agent: what they are doing in a gathering, their traits, wallet, bonds and
// ledger.
import { tr } from '../../../../shared/i18n.module';
import type { AgentSocial } from '../api.module';
import { active, KINDS, type Program } from './gathering/gathering.module';
import { bondBetween, personaFor, TRAITS } from './persona.module';
import type { SocialStage } from './stage.module';
import type { WalletEntry } from './wallet.type';

/** How each TV program is called in "Watching football on the TV". */
const PROGRAM_NAME: Readonly<Record<Program, () => string>> = {
  futebol: () => tr('futebol'),
  novela: () => tr('novela'),
  desenho: () => tr('desenho'),
};

/** "Rafaela", "Rafaela and Bia", "Rafaela, Bia and Caio". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return tr('{0} e {1}', [names[0], names[1]]);
  return tr('{0} e {1}', [names.slice(0, -1).join(', '), names[names.length - 1]]);
}

/** "Watching TV with Rafaela and Bia": what the agent is doing in a gathering, if they are in one. */
export function describeDoing(stage: SocialStage, id: string): string | null {
  const gathering = stage.sim.chars.get(id)?.gathering;
  if (!gathering || gathering.phase === 'ended') return null;
  const others = active(gathering)
    .filter((member) => member.id !== id)
    .map((member) => stage.sim.chars.get(member.id)?.info.name)
    .filter((name): name is string => !!name);
  const kind = KINDS[gathering.kind];
  const label = gathering.kind === 'tv' && gathering.program ? tr('Vendo {0} na TV', [PROGRAM_NAME[gathering.program]()]) : kind.label;
  const going = gathering.phase === 'gather' ? tr(' (a caminho)') : '';
  const bet = gathering.bet && kind.match ? tr(' · valendo 🪙{0}', [gathering.bet]) : '';
  return `${kind.emoji} ${label}${others.length ? tr(' com {0}', [joinNames(others)]) : ''}${bet}${going}`;
}

/** The bonds of an agent with the colleagues in the office: friends first, then by name. */
function bondsOf(stage: SocialStage, id: string, wallet: WalletEntry | undefined): AgentSocial['bonds'] {
  const self = stage.sim.chars.get(id)!;
  const bonds: AgentSocial['bonds'] = [];
  for (const other of stage.sim.chars.values()) {
    if (other === self || other.leaving || other.gone) continue;
    const kind = bondBetween(self.info.seed, other.info.seed);
    const record = wallet?.vs[other.id];
    if (kind) bonds.push({ id: other.id, name: other.info.name, kind, record: record ? [record[0], record[1]] : null });
  }
  return bonds.sort((first, second) =>
    first.kind === second.kind ? first.name.localeCompare(second.name) : first.kind === 'amizade' ? -1 : 1,
  );
}

/** Everything the interface shows about the social life of a present agent (null if they are not in the office). */
export function describeSocial(stage: SocialStage, id: string): AgentSocial | null {
  const char = stage.sim.chars.get(id);
  if (!char) return null;
  const persona = personaFor(char.info.seed);
  const wallet = stage.wallets.get(id);
  return {
    traits: persona.traits.map((trait) => ({ emoji: TRAITS[trait].emoji, label: TRAITS[trait].label, desc: TRAITS[trait].desc })),
    catchphrase: persona.catchphrase,
    coins: wallet?.coins ?? 0,
    earned: wallet?.earned ?? 0,
    wins: wallet?.wins ?? 0,
    losses: wallet?.losses ?? 0,
    bonds: bondsOf(stage, id, wallet),
    doing: describeDoing(stage, id),
    ledger: wallet ? wallet.ledger.map((entry) => ({ ...entry })) : [],
  };
}
