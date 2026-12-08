// The segmented choices of the settings popover: office behavior (bubbles, movement, day/night) and look (theme, common rooms, language).
import type { UiContext } from './context.type';
import { h } from './dom.component';
import type { UiPrefs } from './prefs.module';
import { segmented, type Segmented } from './settings-controls.component';
import { pickLanguage, type LanguageChoice } from './settings-language.module';
import { LOCALES, tr } from '../../../shared/i18n.module';

/** All the segmented choices of the popover. */
export interface Segments {
  bubbles: Segmented<UiPrefs['bubbles']>;
  liveliness: Segmented<UiPrefs['liveliness']>;
  daylight: Segmented<UiPrefs['daylight']>;
  theme: Segmented<UiPrefs['theme']>;
  coreLayout: Segmented<UiPrefs['coreLayout']>;
  language: Segmented<LanguageChoice>;
}

/** Adds a hint line under a segmented control. */
function withHint<T extends string>(control: Segmented<T>, hint: string): Segmented<T> {
  control.row.append(h('span', { class: 'ui-set__hint', text: hint }));
  return control;
}

/** The choices that change how the office moves and looks. */
export function createOfficeSegments(ctx: UiContext): Pick<Segments, 'bubbles' | 'liveliness' | 'daylight'> {
  const bubbles = segmented<UiPrefs['bubbles']>(
    tr('Balões de atividade'),
    [
      ['all', tr('Todos')],
      ['important', tr('Importantes')],
      ['none', tr('Nenhum')],
    ],
    (value) => ctx.updatePrefs({ bubbles: value }),
  );
  const liveliness = segmented<UiPrefs['liveliness']>(
    tr('Movimento pelo escritório'),
    [
      ['calm', tr('Calmo')],
      ['normal', tr('Normal')],
      ['lively', tr('Agitado')],
    ],
    (value) => ctx.updatePrefs({ liveliness: value }),
  );
  const daylight = withHint(
    segmented<UiPrefs['daylight']>(
      tr('Ciclo dia/noite'),
      [
        ['auto', tr('Automático')],
        ['day', tr('Sempre dia')],
        ['night', tr('Sempre noite')],
      ],
      (value) => ctx.updatePrefs({ daylight: value }),
    ),
    tr('Automático: céu, luzes e sol nas janelas seguem a hora local.'),
  );
  return { bubbles, liveliness, daylight };
}

function createThemeSegment(ctx: UiContext): Segmented<UiPrefs['theme']> {
  return withHint(
    segmented<UiPrefs['theme']>(
      tr('Tema do escritório'),
      [
        ['auto', tr('Automático')],
        ['none', tr('Nenhum')],
        ['christmas', tr('Natal')],
        ['halloween', tr('Halloween')],
      ],
      (value) => ctx.updatePrefs({ theme: value }),
    ),
    tr(
      'Automático: Halloween em outubro e Natal de 1º de novembro a 26 de dezembro; no resto do ano, o visual original. Nenhum: sempre o original.',
    ),
  );
}

function createCoreLayoutSegment(ctx: UiContext): Segmented<UiPrefs['coreLayout']> {
  return withHint(
    segmented<UiPrefs['coreLayout']>(
      tr('Salas comuns'),
      [
        ['full', tr('Completas')],
        ['compact', tr('Compactas')],
      ],
      (value) => {
        if (value === ctx.prefs.coreLayout) return;
        ctx.updatePrefs({ coreLayout: value });
        // The project rooms change column: the building is assembled again when the page loads.
        location.reload();
      },
    ),
    tr('Compactas: só a recepção e um lounge com copa, sem banheiros, deixando mais espaço para as salas de projeto. A página recarrega.'),
  );
}

/** Language names always in their own language, so whoever does not understand the current one can find theirs. */
function createLanguageSegment(): Segmented<LanguageChoice> {
  return withHint(
    segmented<LanguageChoice>(
      tr('Idioma da interface'),
      [['auto', tr('Automático')], ...LOCALES.map((locale): [LanguageChoice, string] => [locale.id, locale.name])],
      (value) => pickLanguage(value),
    ),
    tr(
      'Os textos das atividades vêm do servidor: seguem CREW_LANG ou o idioma do sistema onde o Crew roda (o inglês, só com CREW_LANG=en).',
    ),
  );
}

/** The choices about theme, common rooms and language. */
export function createLookSegments(ctx: UiContext): Pick<Segments, 'theme' | 'coreLayout' | 'language'> {
  return { theme: createThemeSegment(ctx), coreLayout: createCoreLayoutSegment(ctx), language: createLanguageSegment() };
}
