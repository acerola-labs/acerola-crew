// Claude Code copies only the plugin folder. This subset of the shared dictionaries
// lives here so it works without external imports; server/test/mod-i18n.test.ts checks the parity.
const dictionaries: Record<string, Readonly<Record<string, string>>> = {
  en: {
    'responder no terminal': 'answer in the terminal',
    '🏢 {0} precisa de você em {1}': '🏢 {0} needs you in {1}',
    '🏢 {0} precisam de você: {1}{2}': '🏢 {0} need you: {1}{2}',
    ' e mais {0}': ' and {0} more',
    '1 agente': '1 agent',
    '{0} agentes': '{0} agents',
    'ninguém precisa de você': 'nobody needs you',
    '1 precisa de você': '1 needs you',
    '{0} precisam de você': '{0} need you',
    'Crew {0} em {1}': 'Crew {0} at {1}',
    '{0} · {1} trabalhando · {2}': '{0} · {1} working · {2}',
    ' · dá para responder pelo escritório': ' · you can reply from the office',
    'O Crew não respondeu em {0}. Para subir: npm run docker:up na pasta do Crew.':
      'Crew did not respond at {0}. To start it: npm run docker:up in the Crew folder.',
    'O Crew em {0} está numa versão sem a rota do mod. Para atualizar: git pull e npm run docker:up na pasta do Crew.':
      'Crew at {0} is running a version without the mod endpoint. To update: git pull and npm run docker:up in the Crew folder.',
    'Resumo do Crew: quantos agentes, quem trabalha e quem precisa de você': 'Crew summary: agent counts, who is working and who needs you',
  },
};

let locale = 'pt';

/** Sets the language from CREW_LANG (`en`, `en_US.UTF-8`...); without a supported value, Portuguese is kept. */
export function setLanguage(value: string | undefined): void {
  locale = (value ?? '').trim().toLowerCase().split(/[-_.]/)[0];
}

/** Translates a Portuguese text (the key is the text itself) into the current language, filling the `{0}`, `{1}`... placeholders. */
// quality-allow: `tr` is the name used by every caller of the app and of the mods (renaming would break the i18n check)
export function tr(src: string, args: readonly unknown[] = []): string {
  const text = dictionaries[locale]?.[src] ?? src;
  return text.replace(/\{(\d+)\}/g, (match, index: string) => (Number(index) < args.length ? String(args[Number(index)]) : match));
}
