// Made-up content of the demo terminal: thoughts, closing summaries, sample files, code snippets and edits. Nothing here is
// real data. Texts that depend on the language call tr() when used, never at load.
import type { Activity } from '../../types.type';
import { tr } from '../../i18n.module';

/** Sample files of the fake projects, by the language the project name suggests. */
export const SAMPLE_FILES: Record<'ts' | 'py' | 'astro', readonly string[]> = {
  ts: ['src/app.ts', 'src/utils/format.ts', 'src/components/Item.tsx', 'tests/app.test.ts'],
  py: ['pipelines/ingest.py', 'pipelines/transform.py', 'tests/test_transform.py', 'requirements.txt'],
  astro: ['src/pages/index.astro', 'src/components/Hero.astro', 'src/content/blog/lancamento.md', 'astro.config.mjs'],
};

/** Made-up thoughts of the fake agents. */
export const THOUGHTS = [
  tr('Antes de mexer, vale entender como esse fluxo está montado hoje.'),
  tr('O mais seguro é cobrir com um teste primeiro e depois ajustar o código.'),
  tr('Acho que o problema está no cálculo; vou conferir quem chama essa função.'),
  tr('Dá para resolver com uma mudança pequena, sem quebrar a API existente.'),
  tr('Preciso checar se outros lugares dependem desse comportamento.'),
];

/** Made-up closing summaries of a finished turn. */
export const SUMMARIES = [
  tr('Pronto! Ajustei o necessário e os testes passaram.'),
  tr('Feito. A mudança ficou pequena e coberta por testes.'),
  tr('Concluí a tarefa; deixei tudo verde no build e nos testes.'),
  tr('Terminei. Se quiser, posso abrir um PR com essas mudanças.'),
];

/** Builds a plausible code snippet for a file, given the PascalCase name of the file. */
type SnippetBuilder = (name: string) => string[];

const TSX_SNIPPET: SnippetBuilder = (name) => [
  `import { useMemo } from 'react';`,
  '',
  `export function ${name}({ items }: ${name}Props) {`,
  '  const total = useMemo(() => items.reduce((soma, item) => soma + item.preco * item.qtd, 0), [items]);',
  '  return <Resumo total={total} itens={items.length} />;',
  '}',
];

const TS_SNIPPET: SnippetBuilder = (name) => [
  `import { db } from './db';`,
  '',
  `export async function ${name.charAt(0).toLowerCase()}${name.slice(1)}(id: string) {`,
  `  const registro = await db.find(id);`,
  `  if (!registro) throw new Error('não encontrado');`,
  '  return registro;',
  '}',
];

const YAML_SNIPPET: SnippetBuilder = () => ['services:', '  db:', '    image: postgres:17', '    ports:', '      - "5432:5432"'];

/** Plausible snippets by file extension (for Read and Write); an unknown extension gets the robots.txt one. */
const SNIPPETS: Record<string, SnippetBuilder> = {
  tsx: TSX_SNIPPET,
  ts: TS_SNIPPET,
  js: TS_SNIPPET,
  mjs: TS_SNIPPET,
  py: () => [
    'import pandas as pd',
    '',
    'def transformar(df: pd.DataFrame) -> pd.DataFrame:',
    '    df = df.drop_duplicates(subset=["evento_id"])',
    '    df["criado_em"] = pd.to_datetime(df["criado_em"], utc=True)',
    '    return df',
  ],
  sql: () => [
    'CREATE TABLE refunds (',
    '  id UUID PRIMARY KEY,',
    '  payment_id UUID NOT NULL REFERENCES payments(id),',
    '  amount NUMERIC(12, 2) NOT NULL,',
    '  created_at TIMESTAMPTZ NOT NULL DEFAULT now()',
    ');',
  ],
  css: () => [':root {', '  --cor-primaria: #1f5fa8;', '  --raio: 8px;', '}', '', '.botao { border-radius: var(--raio); }'],
  json: () => [
    '{',
    `  "name": "projeto-demo",`,
    '  "version": "1.5.0",',
    '  "scripts": { "test": "vitest run", "build": "vite build" }',
    '}',
  ],
  md: () => ['---', tr('titulo: Lançamento'), '---', '', '# Novidades', '', tr('Agora o site carrega mais rápido.')],
  yml: YAML_SNIPPET,
  yaml: YAML_SNIPPET,
  astro: () => [
    '---',
    `import Layout from '../layouts/Layout.astro';`,
    '---',
    '',
    '<Layout titulo="Início">',
    '  <h1>Bem-vindo</h1>',
    '</Layout>',
  ],
};

const DEFAULT_SNIPPET: SnippetBuilder = () => ['User-agent: *', 'Allow: /', '', 'Sitemap: https://www.example.com/sitemap.xml'];

/** A plausible code snippet by file extension (for Read and Write). */
export function snippetFor(extension: string, name: string): string[] {
  return (Object.hasOwn(SNIPPETS, extension) ? SNIPPETS[extension] : DEFAULT_SNIPPET)(name);
}

/** Old -> new line pairs by file kind; built on use because some texts depend on the active language. */
function editPairsByKind(): Record<string, Array<[string, string]>> {
  return {
    tsx: [
      [
        '  const total = items.reduce((soma, item) => soma + item.preco, 0);',
        '  const total = items.reduce((soma, item) => soma + item.preco * item.qtd, 0);',
      ],
      ['  return <Resumo total={total} />;', '  return <Resumo total={total} itens={items.length} />;'],
    ],
    ts: [
      ['  if (!registro) return null;', "  if (!registro) throw new Error('não encontrado');"],
      ['const LIMITE = 10;', 'const LIMITE = 50;'],
    ],
    py: [['    df["criado_em"] = pd.to_datetime(df["criado_em"])', '    df["criado_em"] = pd.to_datetime(df["criado_em"], utc=True)']],
    sql: [['  amount NUMERIC(10, 2),', '  amount NUMERIC(12, 2) NOT NULL,']],
    css: [['  --cor-primaria: #2b6cb0;', '  --cor-primaria: #1f5fa8;']],
    json: [['  "version": "1.4.0",', '  "version": "1.5.0",']],
    md: [['# Novidades', tr('# Novidades da versão 1.5')]],
    yml: [['    image: postgres:16', '    image: postgres:17']],
    astro: [['  <h1>Bem-vindo</h1>', '  <h1>Bem-vindo à nossa loja</h1>']],
  };
}

/** The edit-pair group each extension uses (JavaScript shares the TypeScript one, "yaml" the "yml" one). */
const EDIT_KIND_BY_EXTENSION: Record<string, string> = { js: 'ts', mjs: 'ts', yaml: 'yml' };

const DEFAULT_EDIT_PAIRS: Array<[string, string]> = [['Allow: /', 'Allow: /\nDisallow: /admin']];

/** The plausible old -> new pairs of an extension (for Edit). */
export function editPairsFor(extension: string): Array<[string, string]> {
  return editPairsByKind()[EDIT_KIND_BY_EXTENSION[extension] ?? extension] ?? DEFAULT_EDIT_PAIRS;
}

/** The tool a generic activity of each kind shows as. */
export const TOOL_BY_KIND: Partial<Record<Activity['kind'], string>> = {
  communicate: 'SendMessage',
  ask: 'AskUserQuestion',
  skill: 'Skill',
  browser: 'playwright - browser_navigate (MCP)',
  mcp: 'MCP',
  read: 'Read',
  edit: 'Edit',
  write: 'Write',
  search: 'Grep',
  run: 'Bash',
  test: 'Bash',
  git: 'Bash',
  web: 'WebFetch',
};
