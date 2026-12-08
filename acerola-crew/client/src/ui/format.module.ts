// Formatting in the active language (PT-BR by default): times, numbers, usage and labels. Pure functions (no DOM),
// tested in ui/format.module.test.ts. Time and usage-window formatting live in their own modules and are re-exported here.
import { intlLocale, tr } from '../../../shared/i18n.module';

export {
  calendarDayDiff,
  compactDuration,
  formatClock,
  formatCountdown,
  formatDateTime,
  formatDuration,
  formatElapsed,
  formatResetAt,
  relativeTime,
} from './duration-format.module';
export { clampPercent, FIVE_HOURS_MS, usageLevel, usageWindowView, WEEK_MS } from './usage-window.module';
export type { UsageLevel, UsageWindowView } from './usage-window.module';

const LOCALE = intlLocale();

const numberFormat1 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
const integerFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const usdFormat = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

const THOUSAND = 1_000;
const MILLION = 1_000_000;
const NON_BREAKING_SPACE = /\u00a0/g;
const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Compact tokens: "850", "12,3 k", "1,2 M". */
export function formatTokens(count: number): string {
  const value = Math.max(0, count);
  if (value < THOUSAND) return integerFormat.format(value);
  if (value < MILLION) return `${numberFormat1.format(value / THOUSAND)} k`;
  return `${numberFormat1.format(value / MILLION)} M`;
}

/** Whole number with a thousands separator: "12.345". */
export function formatInt(count: number): string {
  return integerFormat.format(count);
}

/** Text of the compactions row in the drawer; `null` hides the row (missing, 0, negative or not finite). */
export function compactionsValue(count: number | undefined): string | null {
  if (count === undefined || !Number.isFinite(count) || count < 1) return null;
  return formatInt(count);
}

/** Cost in dollars: "US$ 1,23". */
export function formatUSD(amount: number): string {
  return usdFormat.format(amount).replace(NON_BREAKING_SPACE, ' ');
}

/** "1 agente", "3 agentes" */
export function plural(count: number, singular: string, pluralForm: string): string {
  return `${formatInt(count)} ${count === 1 ? singular : pluralForm}`;
}

/** Removes accents and normalizes for searches ("Joao" with a tilde -> "joao"). */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase().trim();
}

/** Codex model name: "gpt-5.3-codex" -> "GPT-5.3 Codex", "gpt-5.1-codex-mini" -> "GPT-5.1 Codex Mini", "gpt-5" -> "GPT-5". */
const GPT_MODEL = /^gpt-(\d+(?:\.\d+)?[a-z]?)((?:-[a-z][a-z0-9]*)*)$/i;
/** Claude model name formats: "claude-opus-5-5", "claude-sonnet-4-5-20250929", "claude-opus-4-20250514", "claude-3-5-sonnet-20241022". */
const CLAUDE_MODEL = /claude-(?:(\d{1,2}(?:-\d{1,2})?)-)?([a-z]+)(?:-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?)?/i;

/** The word with its first letter in upper case and the rest in lower case. */
function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** Pretty name of a Codex model, or null when the name is not one. */
function prettyGptModel(model: string): string | null {
  const match = GPT_MODEL.exec(model);
  if (!match) return null;
  const words = match[2].split('-').filter(Boolean).map(capitalize);
  return [`GPT-${match[1]}`, ...words].join(' ');
}

/** Version of a Claude model from its name parts ("3-5" in front of the family, or the digits after it). */
function claudeVersion(leading: string | undefined, major: string | undefined, minor: string | undefined): string {
  if (leading) return leading.replace('-', '.');
  if (!major) return '';
  return minor ? `${major}.${minor}` : major;
}

/** Short model name: "claude-opus-5-5" -> "Opus 5.5". Keeps the original if it is not recognized. */
export function prettyModel(model: string | undefined): string {
  if (!model) return '—';
  const gpt = prettyGptModel(model);
  if (gpt) return gpt;
  const match = CLAUDE_MODEL.exec(model);
  if (!match) return model;
  const family = capitalize(match[2]);
  const version = claudeVersion(match[1], match[3], match[4]);
  return version ? `${family} ${version}` : family;
}

const PERMISSION_LABELS: Record<string, string> = {
  default: tr('Padrão (pergunta)'),
  acceptEdits: tr('Aceita edições'),
  plan: tr('Modo plano'),
  bypassPermissions: tr('Sem confirmações'),
  dontAsk: tr('Não pergunta'),
  auto: tr('Automático'),
};

/** Label of a permission mode (unknown modes pass through as they came; none shows a dash). */
export function permissionLabel(mode: string | undefined): string {
  if (!mode) return '—';
  return PERMISSION_LABELS[mode] ?? mode;
}

const UNIX_HOME = /^\/(?:Users|home)\/[^/]+(?=\/|$)/;
const WINDOWS_HOME = /^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/;

/** Shortens paths under the home folder: "/Users/ana/projetos/x" -> "~/projetos/x". */
export function shortPath(path: string): string {
  return path.replace(UNIX_HOME, '~').replace(WINDOWS_HOME, '~');
}
