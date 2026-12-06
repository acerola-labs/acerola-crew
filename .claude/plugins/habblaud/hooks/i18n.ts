// O Claude Code copia só a pasta do plugin. Este subconjunto dos dicionários compartilhados
// fica aqui para funcionar sem imports externos; server/test/mod-i18n.test.ts confere a paridade.
const dictionaries: Record<string, Readonly<Record<string, string>>> = {
  "en": {
    "responder no terminal": "answer in the terminal",
    "🏢 {0} precisa de você em {1}": "🏢 {0} needs you in {1}",
    "🏢 {0} precisam de você: {1}{2}": "🏢 {0} need you: {1}{2}",
    " e mais {0}": " and {0} more",
    "1 agente": "1 agent",
    "{0} agentes": "{0} agents",
    "ninguém precisa de você": "nobody needs you",
    "1 precisa de você": "1 needs you",
    "{0} precisam de você": "{0} need you",
    "Habblaud {0} em {1}": "Habblaud {0} at {1}",
    "{0} · {1} trabalhando · {2}": "{0} · {1} working · {2}",
    " · dá para responder pelo escritório": " · you can reply from the office",
    "O Habblaud não respondeu em {0}. Para subir: npm run docker:up na pasta do Habblaud.": "Habblaud did not respond at {0}. To start it: npm run docker:up in the Habblaud folder.",
    "O Habblaud em {0} está numa versão sem a rota do mod. Para atualizar: git pull e npm run docker:up na pasta do Habblaud.": "Habblaud at {0} is running a version without the mod endpoint. To update: git pull and npm run docker:up in the Habblaud folder.",
    "Resumo do Habblaud: quantos agentes, quem trabalha e quem precisa de você": "Habblaud summary: agent counts, who is working and who needs you"
  }
}

let locale = 'pt'

/** HABBLAUD_LANG explícito; sem configuração, preserva o português. */
export function setLanguage(value: string | undefined): void {
  locale = (value ?? '').trim().toLowerCase().split(/[-_.]/)[0]
}

export function tr(src: string, args: readonly unknown[] = []): string {
  const text = dictionaries[locale]?.[src] ?? src
  return text.replace(/\{(\d+)\}/g, (match, index: string) => Number(index) < args.length ? String(args[Number(index)]) : match)
}
