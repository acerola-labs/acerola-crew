// English translations (shared code, part 2 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of shared code (part 2 of 4), keyed by the original PT text. */
export const EN_SHARED_2: Readonly<Record<string, string>> = {
  'Instalar as dependências': 'Install the dependencies',
  'Rodar os testes do módulo': 'Run the module tests',
  'Compilar o projeto': 'Compile the project',
  'Baixar a imagem do banco': 'Pull the database image',
  Empresa: 'Company',
  '(demonstração)': '(demo)',
  'Respondido no Crew': 'Answered in Crew',
  'Aprovado no Crew (sempre permitir)': 'Approved in Crew (always allow)',
  'Aprovado no Crew': 'Approved in Crew',
  'Recusado no Crew': 'Denied in Crew',
  '✋ {0} precisa de você em {1}: {2}': '✋ {0} needs you in {1}: {2}',
  '🏗️ Nova sala: {0}': '🏗️ New room: {0}',
  '👋 {0} chegou em {1}{2}': '👋 {0} arrived in {1}{2}',
  '🚪 {0} encerrou a sessão': '🚪 {0} ended the session',
  'Juntando os resultados da equipe': "Gathering the team's results",
  '✅ {0} concluiu em {1}': '✅ {0} finished in {1}',
  '{0} frentes em paralelo': '{0} workstreams in parallel',
  '📦 {0} entregou “{1}” para {2}': '📦 {0} delivered “{1}” to {2}',
  '⏳ {0} está esperando o shell em {1}: {2}': '⏳ {0} is waiting on the shell in {1}: {2}',
  '✅ {0}: shell terminou em {1} — {2}': '✅ {0}: shell finished in {1} — {2}',
  '❌ {0}: shell falhou em {1} — {2}': '❌ {0}: shell failed in {1} — {2}',

  // shared/demo/terminal.ts
  'Antes de mexer, vale entender como esse fluxo está montado hoje.':
    "Before touching anything, it's worth understanding how this flow is built today.",
  'O mais seguro é cobrir com um teste primeiro e depois ajustar o código.':
    'The safest move is to cover it with a test first and then adjust the code.',
  'Acho que o problema está no cálculo; vou conferir quem chama essa função.':
    "I think the problem is in the calculation; I'll check who calls this function.",
  'Dá para resolver com uma mudança pequena, sem quebrar a API existente.':
    'This can be fixed with a small change, without breaking the existing API.',
  'Preciso checar se outros lugares dependem desse comportamento.': 'I need to check whether other places depend on this behavior.',
  'Pronto! Ajustei o necessário e os testes passaram.': 'Done! I adjusted what was needed and the tests passed.',
  'Feito. A mudança ficou pequena e coberta por testes.': 'Done. The change is small and covered by tests.',
  'Concluí a tarefa; deixei tudo verde no build e nos testes.': 'Task complete; the build and the tests are all green.',
  'Terminei. Se quiser, posso abrir um PR com essas mudanças.': 'Finished. If you want, I can open a PR with these changes.',
  'titulo: Lançamento': 'titulo: Launch',
  'Agora o site carrega mais rápido.': 'The site now loads faster.',
  '# Novidades da versão 1.5': "# What's new in version 1.5",
  '✓ {0} testes passaram ({1} arquivos)\nDuração: {2}s': '✓ {0} tests passed ({1} files)\nDuration: {2}s',
  'Migração 004_refunds aplicada\nSeed concluído ({0} registros)': 'Migration 004_refunds applied\nSeed complete ({0} records)',
  '✓ Nenhum problema encontrado ({0} arquivos)': '✓ No problems found ({0} files)',
  'Performance: {0}\nAcessibilidade: {1}\nBoas práticas: 100\nSEO: 100':
    'Performance: {0}\nAccessibility: {1}\nBest practices: 100\nSEO: 100',
  'Servidor de desenvolvimento rodando em http://localhost:5173': 'Development server running at http://localhost:5173',
  'Processados {0} registros em {1}s': 'Processed {0} records in {1}s',
  '✓ Comando concluído': '✓ Command complete',
  'Comando rodando em segundo plano (sessão {0}).': 'Command running in the background (session {0}).',
  'Comando rodando em segundo plano (id b{0}). Você recebe um aviso quando ele terminar.':
    "Command running in the background (id b{0}). You'll be notified when it finishes.",
  'Tarefa em segundo plano falhou: {0}': 'Background task failed: {0}',
  'Tarefa em segundo plano concluída: {0}': 'Background task completed: {0}',
  'Deixei rodando em segundo plano: {0}. Volto assim que terminar.':
    "Left it running in the background: {0}. I'll be back as soon as it finishes.",
  'Os subagentes terminaram; vou juntar o que cada um encontrou.': "The subagents are done; I'll gather what each one found.",
  'Encontrei o ponto do problema; vou ajustar agora.': 'Found the source of the problem; fixing it now.',
  'Arquivo atualizado: {0}': 'File updated: {0}',
  'Arquivo criado: {0} ({1} linhas)': 'File created: {0} ({1} lines)',
  '{0} — guia completo': '{0} — complete guide',
  'Documentação oficial: {0}': 'Official documentation: {0}',
  'Discussão no fórum: {0}': 'Forum discussion: {0}',
  'A página explica a API com exemplos; o trecho relevante confirma o formato esperado.':
    'The page explains the API with examples; the relevant part confirms the expected format.',
  'Resuma o que importa para a nossa implementação': 'Summarize what matters for our implementation',
  '{0}({1}/{2} concluídas)': '{0}({1}/{2} done)',
  'Lista de tarefas atualizada': 'Task list updated',
  'Subagentes trabalhando em paralelo; os resultados chegam quando terminarem.':
    'Subagents working in parallel; results arrive when they finish.',
  '{0}. Investigue o código de {1} e devolva um resumo curto com os arquivos envolvidos.':
    '{0}. Look into the {1} code and return a short summary with the files involved.',
  'Aguardando você: {0}': 'Waiting on you: {0}',
  'Interrompido pelo usuário': 'Interrupted by user',
  'Entrega: {0}. Resumo enviado ao agente principal.': 'Delivered: {0}. Summary sent to the main agent.',
  'Turno concluído em {0}': 'Turn completed in {0}',
  'Conversa compactada automaticamente': 'Conversation compacted automatically',
  '✓ Concluído': '✓ Done',

  // shared/explain.ts
  'Logo antes, o agente estava: {0}.': 'Just before, the agent was: {0}.',
  'O agente descreve (em inglês): “{0}” — ou seja, {1}…': 'The agent describes it: “{0}” — in other words, {1}…',
  'O agente descreve (em inglês): “{0}”.': 'The agent describes it: “{0}”.',
  'O agente descreve: “{0}”.': 'The agent describes it: “{0}”.',
  'O agente quer acompanhar a saída de um comando que já está rodando.':
    'The agent wants to follow the output of a command that is already running.',
  'O agente quer agendar (ou mudar) uma tarefa que roda sozinha depois.':
    'The agent wants to schedule (or change) a task that runs on its own later.',
  'O agente quer agir numa página do navegador ({0}): clicar, digitar ou preencher.':
    'The agent wants to act on a browser page ({0}): click, type or fill in.',
  'O agente quer alterar um arquivo.': 'The agent wants to change a file.',
  'O agente quer alterar {0} {1}.': 'The agent wants to change {0} {1}.',
  'O agente quer apagar algo no serviço {0} ({1}).': 'The agent wants to delete something in the {0} service ({1}).',
  'O agente quer aplicar mudanças em arquivos (patch).': 'The agent wants to apply changes to files (patch).',
  'O agente quer chamar um ajudante (subagente) para: {0}.': 'The agent wants to call a helper (subagent) to: {0}.',
  'O agente quer chamar um ajudante (subagente).': 'The agent wants to call a helper (subagent).',
  'O agente quer consultar as ferramentas que tem disponíveis.': 'The agent wants to check which tools it has available.',
  'O agente quer consultar o serviço {0} ({1}).': 'The agent wants to query the {0} service ({1}).',
  'O agente quer criar ou alterar algo no serviço {0} ({1}).': 'The agent wants to create or change something in the {0} service ({1}).',
  'O agente quer digitar numa janela de terminal que já está aberta.':
    'The agent wants to type into a terminal window that is already open.',
  'O agente quer entregar o resultado.': 'The agent wants to deliver the result.',
  'O agente quer enviar uma mensagem ou publicar algo pelo serviço {0} ({1}).':
    'The agent wants to send a message or publish something through the {0} service ({1}).',
  'O agente quer fazer uma operação com dinheiro pelo serviço {0} ({1}).':
    'The agent wants to do a money operation through the {0} service ({1}).',
  'O agente quer gravar um arquivo.': 'The agent wants to write a file.',
  'O agente quer gravar {0} {1} (cria ou substitui o conteúdo).': 'The agent wants to write {0} {1} (creates it or replaces its contents).',
  'O agente quer ler uma página da internet.': 'The agent wants to read a web page.',
  'O agente quer ler uma página do site {0}.': 'The agent wants to read a page on the {0} site.',
  'O agente quer ler {0}, {1}.': 'The agent wants to read {0}, {1}.',
  'O agente quer mais permissões do que tem agora.': 'The agent wants more permissions than it has now.',
  'O agente quer mandar algo para você (um aviso ou um arquivo).': 'The agent wants to send you something (a notice or a file).',
  'O agente quer mandar uma mensagem para outro agente ({0}) neste computador.':
    'The agent wants to send a message to another agent ({0}) on this computer.',
  'O agente quer olhar uma página no navegador ({0}).': 'The agent wants to look at a page in the browser ({0}).',
  'O agente quer organizar a própria lista de tarefas.': 'The agent wants to organize its own to-do list.',
  'O agente quer parar um comando que ele mesmo deixou rodando.': 'The agent wants to stop a command it left running itself.',
  'O agente quer pesquisar na internet: “{0}”.': 'The agent wants to search the internet: “{0}”.',
  'O agente quer procurar arquivos ou trechos de código{0}.': 'The agent wants to search for files or pieces of code{0}.',
  'O agente quer publicar ou atualizar uma página na sua conta do claude.ai.':
    'The agent wants to publish or update a page on your claude.ai account.',
  'O agente quer rodar um comando no terminal.': 'The agent wants to run a command in the terminal.',
  'O agente quer rodar um fluxo com vários ajudantes ao mesmo tempo.':
    'The agent wants to run a workflow with several helpers at the same time.',
  'O agente quer seguir um roteiro pronto (skill {0}).': 'The agent wants to follow a ready-made recipe (skill {0}).',
  'O agente quer trabalhar numa cópia separada do projeto (worktree do git).':
    'The agent wants to work on a separate copy of the project (git worktree).',
  'O agente quer usar a ferramenta {0}.': 'The agent wants to use the {0} tool.',
  'O agente quer ver quais outros agentes estão rodando.': 'The agent wants to see which other agents are running.',
  'O agente quer {0} (e mais {1} comandos).': 'The agent wants to {0} (and {1} more commands).',
  'O agente quer {0} {1} {2}.': 'The agent wants to {0} {1} {2}.',
  'O agente quer {0}, e também {1}.': 'The agent wants to {0}, and also {1}.',
  'O agente quer {0}.': 'The agent wants to {0}.',
  'Risco alto': 'High risk',
  'Risco alto: apaga arquivos novos que ainda não foram salvos no git.': "High risk: deletes new files that haven't been saved to git yet.",
  'Risco alto: apaga arquivos.': 'High risk: deletes files.',
  'Risco alto: apaga dados fora do computador.': 'High risk: deletes data outside the computer.',
  'Risco alto: apaga em outro serviço.': 'High risk: deletes on another service.',
  'Risco alto: apaga fora do projeto, e não dá para desfazer.': "High risk: deletes outside the project, and it can't be undone.",
  'Risco alto: apaga no GitHub, fora do computador.': 'High risk: deletes on GitHub, outside the computer.',
  'Risco alto: apaga ou move em lote.': 'High risk: deletes or moves in bulk.',
  'Risco alto: apaga recursos na nuvem, que podem custar dinheiro para refazer.':
    'High risk: deletes cloud resources, which can cost money to recreate.',
  'Risco alto: apaga, e não dá para desfazer.': "High risk: deletes, and it can't be undone.",
  'Risco alto: apagar não dá para desfazer (fora do git).': "High risk: deleting can't be undone (outside git).",
  'Risco alto: com sudo o comando pode mudar qualquer coisa do sistema.':
    'High risk: with sudo the command can change anything on the system.',
  'Risco alto: commits só daquela branch podem se perder.': 'High risk: commits only on that branch may be lost.',
  'Risco alto: dados apagados não voltam.': "High risk: deleted data doesn't come back.",
  'Risco alto: envolve dinheiro.': 'High risk: involves money.',
  'Risco alto: fecha tudo que está aberto.': 'High risk: closes everything that is open.',
  'Risco alto: mexe em chaves, senhas ou pastas do sistema.': 'High risk: touches keys, passwords or system folders.',
  'Risco alto: mexe em senhas e chaves de acesso.': 'High risk: touches passwords and access keys.',
  'Risco alto: mexe em serviços no ar, e pode gerar custo.': 'High risk: touches live services, and can generate costs.',
  'Risco alto: mexe nas configurações ou nas chaves do sistema.': 'High risk: touches system settings or keys.',
  'Risco alto: muda o código principal do repositório.': "High risk: changes the repository's main code.",
};
