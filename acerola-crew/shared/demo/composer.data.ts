// Fake data of the message box for the demo mode (?mock=1 and the demo): the slash commands of a session and the files of
// a project. This way the command menu and the `@` show up in screenshots without a real session or project. The command
// descriptions come in English, the way Claude Code sends them.
import type { SessionCommand } from '../types.type';

/** Fake slash commands of a session (built-in, plugin and user ones). */
export const DEMO_COMMANDS: readonly SessionCommand[] = [
  { name: 'clear', description: 'Start a new session with empty context', source: 'builtin' },
  { name: 'compact', description: 'Free up context by summarizing the conversation so far', source: 'builtin' },
  { name: 'config', description: 'Open settings', source: 'builtin' },
  { name: 'context', description: 'Visualize current context usage as a colored grid', source: 'builtin' },
  { name: 'init', description: 'Initialize a new CLAUDE.md file with codebase documentation', source: 'builtin' },
  { name: 'model', description: 'Set the AI model for Claude Code', source: 'builtin' },
  { name: 'recap', description: 'Generate a one-line session recap now', source: 'builtin' },
  { name: 'rename', description: 'Rename the current conversation', source: 'builtin' },
  { name: 'security-review', description: 'Complete a security review of the pending changes on the current branch', source: 'builtin' },
  { name: 'usage', description: 'Show session cost, plan usage, and activity stats', source: 'builtin' },
  { name: 'crew', description: 'Resumo do escritório do Crew', source: 'plugin' },
  { name: 'revisar-pr', description: 'Revisa o pull request aberto no branch atual', source: 'user' },
];

/** Files of a fake project, for the `@` of the message box. */
export const DEMO_FILES: readonly string[] = [
  'README.md',
  'package.json',
  'tsconfig.json',
  'docs/arquitetura.md',
  'docs/roteiro.md',
  'src/index.ts',
  'src/app.ts',
  'src/config.ts',
  'src/api/pedidos.ts',
  'src/api/clientes.ts',
  'src/api/pagamentos.ts',
  'src/ui/carrinho.tsx',
  'src/ui/checkout.tsx',
  'src/ui/componentes/botao.tsx',
  'src/ui/componentes/tabela.tsx',
  'tests/pedidos.test.ts',
  'tests/pagamentos.test.ts',
];

