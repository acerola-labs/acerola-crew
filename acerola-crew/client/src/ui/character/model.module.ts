// Character editor, pure part (no DOM): when the drawer offers editing, how the parts are grouped, the Portuguese labels
// and what goes to the server in `parts`. The interface lives in character-editor.component.ts.
import { PART_KEYS, type AppearanceParts, type PartKey } from '../../../../shared/appearance/appearance.module';
import { isDemoId } from '../../../../shared/timeline/timeline.module';
import type { AgentInfo } from '../../../../shared/types.type';
import type { Appearance } from '../../art/api.type';
import { tr } from '../../../../shared/i18n.module';

/** The facts about the page and the agent that decide whether the character can be edited. */
export interface EditGate {
  /** The agent is still in the office. */
  live: boolean;
  /** meta.terminal: Crew is only reachable from the computer itself (local bind). */
  terminal: boolean;
  /** The page was opened through localhost/127.x (the server refuses the rest). */
  local: boolean;
  replaying: boolean;
  mock: boolean;
}

/**
 * Does the "Editar personagem" pencil show? Only for the real main agent, live, not leaving (offline: the server would
 * answer 404) and with local access (the terminal lock).
 */
export function canEditCharacter(agent: Pick<AgentInfo, 'id' | 'kind' | 'status'>, gate: EditGate): boolean {
  const isLiveMain = agent.kind === 'main' && agent.status !== 'offline' && gate.live;
  return isLiveMain && gate.terminal && gate.local && !gate.replaying && !gate.mock && !isDemoId(agent.id);
}

/** Parts that differ from the appearance the seed rolls (what goes in `parts`), in PART_KEYS order. */
export function changedParts(base: Appearance, edited: Appearance): AppearanceParts {
  const out: Record<string, string> = {};
  for (const key of PART_KEYS) {
    const value = edited[key];
    if (value !== undefined && value !== base[key]) out[key] = value;
  }
  return out as AppearanceParts;
}

/** One row of the editor: the part it edits, its label and whether it is a style carousel or a color list. */
export interface EditorRow {
  key: PartKey;
  label: string;
  kind: 'style' | 'color';
}

/** Context of each group: the editor draws a divider only when the context changes. */
export type EditorSection = 'body' | 'outfit' | 'extras';

/** The editor groups (skin, hair, ...) in display order, each with its rows. */
export const EDITOR_GROUPS: readonly { title: string; section: EditorSection; rows: readonly EditorRow[] }[] = [
  { title: tr('Pele'), section: 'body', rows: [{ key: 'skin', label: tr('Tom'), kind: 'color' }] },
  {
    title: tr('Cabelo'),
    section: 'body',
    rows: [
      { key: 'hairStyle', label: tr('Estilo'), kind: 'style' },
      { key: 'hair', label: tr('Cor'), kind: 'color' },
    ],
  },
  { title: tr('Barba'), section: 'body', rows: [{ key: 'facialHair', label: tr('Estilo'), kind: 'style' }] },
  { title: tr('Olhos'), section: 'body', rows: [{ key: 'eyes', label: tr('Cor'), kind: 'color' }] },
  {
    title: tr('Parte de cima'),
    section: 'outfit',
    rows: [
      { key: 'topStyle', label: tr('Estilo'), kind: 'style' },
      { key: 'top', label: tr('Cor'), kind: 'color' },
      { key: 'topAccent', label: tr('Detalhe'), kind: 'color' },
    ],
  },
  {
    title: tr('Parte de baixo'),
    section: 'outfit',
    rows: [
      { key: 'bottomStyle', label: tr('Estilo'), kind: 'style' },
      { key: 'bottom', label: tr('Cor'), kind: 'color' },
    ],
  },
  { title: tr('Sapatos'), section: 'outfit', rows: [{ key: 'shoes', label: tr('Cor'), kind: 'color' }] },
  {
    title: tr('Acessório'),
    section: 'extras',
    rows: [
      { key: 'accessory', label: tr('Tipo'), kind: 'style' },
      { key: 'accessoryColor', label: tr('Cor'), kind: 'color' },
    ],
  },
];

const STYLE_LABELS: Partial<Record<PartKey, Readonly<Record<string, string>>>> = {
  hairStyle: {
    short: tr('Curto'),
    buzz: tr('Raspado'),
    spiky: tr('Espetado'),
    side_part: tr('Repartido'),
    curly: tr('Cacheado'),
    afro: tr('Black power'),
    bob: tr('Chanel'),
    long: tr('Longo'),
    ponytail: tr('Rabo de cavalo'),
    bun: tr('Coque'),
    pigtails: 'Maria-chiquinha',
    mohawk: tr('Moicano'),
    bald: tr('Careca'),
    wavy: tr('Ondulado'),
  },
  topStyle: {
    tshirt: tr('Camiseta'),
    hoodie: tr('Moletom'),
    shirt_tie: tr('Camisa e gravata'),
    sweater: tr('Suéter'),
    jacket: tr('Jaqueta'),
    blouse: tr('Blusa'),
    polo: 'Polo',
  },
  bottomStyle: { pants: tr('Calça'), shorts: tr('Bermuda'), skirt: tr('Saia') },
  accessory: {
    none: tr('Nenhum'),
    glasses: tr('Óculos'),
    sunglasses: tr('Óculos escuros'),
    headphones: tr('Fone'),
    cap: tr('Boné'),
    beanie: tr('Gorro'),
    earrings: tr('Brincos'),
    bow: tr('Laço'),
  },
  facialHair: { none: tr('Sem barba'), stubble: tr('Por fazer'), beard: tr('Barba'), mustache: tr('Bigode'), goatee: tr('Cavanhaque') },
};

/** Portuguese label of a style (hair, clothes, accessory...). */
export function styleLabel(key: PartKey, value: string): string {
  return STYLE_LABELS[key]?.[value] ?? value;
}

/** Does the row show with this appearance? (without an accessory there is no accessory color to pick) */
export function rowVisible(row: EditorRow, appearance: Pick<Appearance, 'accessory'>): boolean {
  return !(row.key === 'accessoryColor' && appearance.accessory === 'none');
}
