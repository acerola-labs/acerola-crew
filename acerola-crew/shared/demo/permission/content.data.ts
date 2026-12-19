// The fake content of the demo permission requests: diffs of fake edits and AskUserQuestion questions.
import { tr } from '../../i18n.module';

/** Lines of a fake diff, in the terminal format ("- old" / "+ new"). */
export const DEMO_DIFFS: readonly string[][] = [
  [
    '- const total = items.reduce((s, i) => s + i.price, 0);',
    '+ const total = items.reduce((s, i) => s + i.price * i.qty, 0);',
    '+ if (total < 0) throw new Error("total inválido");',
  ],
  ['- export const TIMEOUT = 5_000;', '+ export const TIMEOUT = 15_000;'],
  [
    '- <button onClick={save}>Salvar</button>',
    '+ <button onClick={save} disabled={saving}>',
    '+   {saving ? "Salvando…" : "Salvar"}',
    '+ </button>',
  ],
];

/** A fake AskUserQuestion question. */
export interface DemoQuestion {
  header: string;
  question: string;
  multiSelect?: boolean;
  options: Array<{ label: string; description?: string }>;
}

/** Fake AskUserQuestion questions: one single-choice and one where several can be ticked. */
export const DEMO_QUESTIONS: readonly DemoQuestion[][] = [
  [
    {
      header: 'Cache',
      question: tr('Onde guardo o cache das sessões de login?'),
      options: [
        { label: 'Redis', description: tr('Rápido, e já roda no docker-compose do projeto') },
        { label: 'PostgreSQL', description: tr('Uma tabela a mais no banco que já existe') },
        { label: tr('Memória'), description: tr('Mais simples, mas some quando o servidor reinicia') },
      ],
    },
    {
      header: tr('Testes'),
      question: tr('Quais testes eu rodo antes do commit?'),
      multiSelect: true,
      options: [
        { label: tr('Unidade'), description: tr('npm test, cerca de 40 s') },
        { label: tr('Integração'), description: tr('Sobe um banco de teste no Docker') },
        { label: 'E2E', description: tr('Playwright no navegador, uns 5 min') },
      ],
    },
  ],
  [
    {
      header: tr('Erro de rede'),
      question: tr('Como trato a falha de rede no checkout?'),
      options: [
        { label: tr('Tentar de novo'), description: tr('Até 3 tentativas, com espera crescente') },
        { label: tr('Avisar o cliente'), description: tr('Mensagem com um botão para tentar de novo') },
        { label: tr('Guardar e enviar depois'), description: tr('Fila local até a conexão voltar') },
      ],
    },
    {
      header: tr('Telas'),
      question: tr('Em quais telas aplico a mudança?'),
      multiSelect: true,
      options: [{ label: tr('Carrinho') }, { label: tr('Pagamento') }, { label: tr('Confirmação do pedido') }],
    },
  ],
];

/** The questions as text, the way the terminal shows the AskUserQuestion arguments. */
export function questionsText(questions: readonly DemoQuestion[]): string {
  const lines = (question: DemoQuestion): string =>
    [
      question.question,
      ...question.options.map((option) => `  - ${option.label}${option.description ? `: ${option.description}` : ''}`),
    ].join('\n');
  return questions.map(lines).join('\n\n');
}
