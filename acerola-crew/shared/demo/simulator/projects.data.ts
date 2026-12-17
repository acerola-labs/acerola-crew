// The fake projects of the demo simulator (names, files, prompts, tasks, queries, commands and greps). The texts shown to
// the user stay in Portuguese.
import { tr } from '../../i18n.module';
import type { DemoProject } from './simulator.type';

/** The fake projects the simulated agents work on. */
export const PROJECTS: DemoProject[] = [
  {
    name: 'loja-virtual',
    files: [
      'src/pages/Checkout.tsx',
      'src/components/Cart.tsx',
      'src/api/orders.ts',
      'src/hooks/useCart.ts',
      'src/styles/theme.css',
      'tests/cart.test.ts',
      'package.json',
    ],
    prompts: [
      tr('Cria a página de checkout com resumo do pedido'),
      tr('O total do carrinho não atualiza ao remover item'),
      tr('Adiciona cupom de desconto no checkout'),
      tr('Melhora o layout mobile da vitrine'),
    ],
    tasks: [
      tr('Criar página de checkout'),
      tr('Validar formulário de endereço'),
      tr('Integrar cálculo de frete'),
      tr('Escrever testes do carrinho'),
      tr('Ajustar layout mobile'),
    ],
    queries: ['react checkout form validation', tr('cálculo de frete correios api')],
    commands: ['npm test', 'npm run build', 'git status', 'git diff', 'npm run lint', 'git commit -m "feat: checkout"'],
    greps: ['useCart', 'calculateTotal', 'TODO'],
  },
  {
    name: 'api-pagamentos',
    files: [
      'src/routes/payments.ts',
      'src/services/pix.ts',
      'src/db/migrations/004_refunds.sql',
      'src/middleware/auth.ts',
      'tests/pix.test.ts',
      'docker-compose.yml',
    ],
    prompts: [
      tr('Implementa estorno de pagamentos via Pix'),
      tr('Os webhooks estão duplicando cobranças, investiga'),
      tr('Adiciona rate limit nas rotas públicas'),
    ],
    tasks: [
      tr('Mapear fluxo de estorno'),
      tr('Criar migration de refunds'),
      tr('Implementar rota POST /refunds'),
      tr('Idempotência nos webhooks'),
      tr('Cobrir com testes'),
    ],
    queries: [tr('pix devolução api bacen'), 'idempotency key webhook best practices'],
    commands: [
      'npm test',
      'docker compose up -d db',
      'psql -c "select count(*) from payments"',
      'git status',
      'curl -s http://localhost:3000/health',
    ],
    greps: ['webhook', 'idempotencyKey', 'refund'],
  },
  {
    name: 'app-mobile',
    files: ['app/screens/Home.tsx', 'app/screens/Profile.tsx', 'app/navigation/index.tsx', 'app/services/api.ts', 'app.json'],
    prompts: [
      tr('Cria a tela de perfil com foto e edição'),
      tr('A navegação trava ao voltar da tela de detalhes'),
      tr('Adiciona modo escuro no app'),
    ],
    tasks: [tr('Criar tela de perfil'), tr('Upload de foto'), tr('Corrigir navegação'), tr('Tema escuro')],
    queries: ['react native navigation goBack freeze', 'expo image picker permissions'],
    commands: ['npx expo start', 'npm test', 'git status', 'npm install react-native-reanimated'],
    greps: ['navigation.goBack', 'useTheme'],
  },
  {
    name: 'data-pipeline',
    files: ['pipelines/ingest.py', 'pipelines/transform.py', 'dags/daily_report.py', 'requirements.txt', 'tests/test_transform.py'],
    prompts: [
      tr('O relatório diário está vindo com datas erradas'),
      tr('Adiciona deduplicação na ingestão'),
      tr('Otimiza a transformação que está lenta'),
    ],
    tasks: [tr('Investigar fuso horário'), tr('Corrigir parse de datas'), tr('Deduplicar eventos'), tr('Testes de regressão')],
    queries: ['pandas tz_convert daylight saving', 'airflow dag catchup false'],
    commands: ['pytest -q', 'python pipelines/ingest.py --dry-run', 'pip install -r requirements.txt', 'git status'],
    greps: ['tz_localize', 'drop_duplicates'],
  },
  {
    name: 'site-institucional',
    files: [
      'src/pages/index.astro',
      'src/components/Hero.astro',
      'src/content/blog/lancamento.md',
      'astro.config.mjs',
      'public/robots.txt',
    ],
    prompts: [tr('Cria a seção de depoimentos na home'), tr('Melhora o SEO das páginas do blog'), tr('Adiciona formulário de contato')],
    tasks: [tr('Seção de depoimentos'), tr('Meta tags do blog'), 'Sitemap', tr('Formulário de contato')],
    queries: ['astro sitemap integration', 'schema.org organization json-ld'],
    commands: ['npm run build', 'npm run dev', 'git status', 'npx lighthouse http://localhost:4321', 'rm -rf dist && npm run build'],
    greps: ['<meta', 'description'],
  },
  {
    name: 'chatbot-suporte',
    files: ['bot/handlers/faq.ts', 'bot/llm/prompt.ts', 'bot/integrations/zendesk.ts', 'bot/index.ts', 'tests/faq.test.ts'],
    prompts: [
      tr('O bot não está encaminhando para humano'),
      tr('Adiciona integração com o Zendesk'),
      tr('Melhora o prompt para respostas mais curtas'),
    ],
    tasks: [tr('Regra de escalonamento'), tr('Cliente Zendesk'), tr('Ajustar prompt'), tr('Testes de conversa')],
    queries: ['zendesk tickets api create', 'llm handoff to human patterns'],
    commands: ['npm test', 'npm run dev', 'git status', 'git push'],
    greps: ['handoff', 'escalate'],
  },
];

/** Demo projects (the fake "My day" history uses all of them, not only the rooms open at the moment). */
export const DEMO_PROJECT_NAMES: readonly string[] = PROJECTS.map((project) => project.name);
