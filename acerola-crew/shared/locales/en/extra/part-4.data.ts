// English translations (later additions (deliveries, dictation, spawn, remote access, Crew World), part 4 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of later additions (deliveries, dictation, spawn, remote access, Crew World) (part 4 of 4), keyed by the original PT text. */
export const EN_EXTRA_4: Readonly<Record<string, string>> = {
  'trocar a marca desligado: só funciona com o Crew acessível apenas pelo próprio computador':
    'changing the brand is off: it only works with Crew reachable only from this computer',
  'a marca só é trocada pelo próprio computador (http://localhost)': 'the brand can only be changed from this computer (http://localhost)',
  'marca desconhecida: use logo ou signage': 'unknown brand image: use logo or signage',
  'esta engine não tem ícone': 'this tool has no icon',
  'esperado {data} com a imagem PNG em base64': 'expected {data} with the PNG image in base64',
  'imagem ilegível (base64)': 'unreadable image (base64)',
  'só PNG é aceito': 'only PNG is accepted',
  'imagem com tamanho inválido (até {0} px de lado)': 'image with an invalid size (up to {0} px on a side)',
  'Salvar estilo: guarda este visual para usar em outros agentes': 'Save style: keeps this look to use on other agents',
  'Nenhum estilo salvo ainda. Monte um visual e toque na estrela.': 'No saved style yet. Build a look and tap the star.',
  'Fechar estilos salvos': 'Close saved styles',
  'Abrir estilos salvos': 'Open saved styles',
};
