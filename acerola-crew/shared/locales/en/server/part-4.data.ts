// English translations (server and scripts, part 4 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of server and scripts (part 4 of 4), keyed by the original PT text. */
export const EN_SERVER_4: Readonly<Record<string, string>> = {
  // scripts/statusline-install.ts
  '{0} dias': '{0} days',
  'não consegui ler ({0})': "couldn't read ({0})",
  'não é um objeto JSON; nada foi alterado': 'not a JSON object; nothing was changed',
  'JSON inválido; nada foi alterado': 'invalid JSON; nothing was changed',
  'o arquivo mudou desde a leitura; nada foi alterado, rode o comando de novo':
    'the file changed since it was read; nothing was changed, run the command again',
};
