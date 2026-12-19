// English translations (server and scripts, part 2 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of server and scripts (part 2 of 4), keyed by the original PT text. */
export const EN_SERVER_2: Readonly<Record<string, string>> = {
  // server/permissions/registry.ts
  'esperado o JSON do hook PermissionRequest (session_id e tool_name)':
    'expected the PermissionRequest hook JSON (session_id and tool_name)',
  'Pedidos de permissão: falha no relógio ({0}).': 'Permission requests: clock failed ({0}).',
  ' (subagente {0})': ' (subagent {0})',
  'Pergunta: {0}': 'Question: {0}',
  'Pede permissão: {0}': 'Asks for permission: {0}',
  'Explicação do pedido: o refino falhou ({0}); fica a explicação automática.':
    'Request explanation: refinement failed ({0}); the automatic explanation stays.',

  // server/pty/manager.ts
  indisponível: 'unavailable',
  'não consegui encerrar a sessão: {0}': "couldn't end the session: {0}",
  'Agente {0} encerrado pelo escritório.': 'Agent {0} ended from the office.',
  'terminal desligado: {0}': 'terminal disabled: {0}',
  'sessão sem id válido para retomar': 'session has no valid id to resume',
  'não sei a pasta desta sessão': "I don't know this session's folder",
  'não consegui encerrar a sessão no outro terminal: {0}': "couldn't end the session in the other terminal: {0}",
  'Agente {0} não encerrou em {1} s: encerrando à força.': "Agent {0} didn't exit within {1} s: forcing it to close.",
  'Falha ao encerrar à força o processo {0}: {1}': 'Failed to force-kill process {0}: {1}',
  'a sessão no outro terminal não encerrou nem à força; ela continua aberta lá':
    "the session in the other terminal didn't close, even when forced; it's still open there",
  'a sessão foi encerrada no outro terminal, mas não abriu aqui ({0}); para continuar: claude --resume {1}':
    "the session was ended in the other terminal, but didn't open here ({0}); to continue: claude --resume {1}",
  'Agente {0} assumido pelo escritório (sessão {1}).': 'Agent {0} taken over by the office (session {1}).',
  'entrada inválida': 'invalid input',
  'informe a pasta do projeto (caminho absoluto)': 'provide the project folder (absolute path)',
  'pasta não encontrada: {0}': 'folder not found: {0}',
  'conta desconhecida': 'unknown account',
  'limite de {0} terminais abertos': 'limit of {0} open terminals',
  'não consegui abrir o Claude Code: {0}': "couldn't open Claude Code: {0}",
  'Terminal {0} aberto em {1} (conta {2}, retomando {3}).': 'Terminal {0} opened in {1} (account {2}, resuming {3}).',
  'Terminal {0} aberto em {1} (conta {2}).': 'Terminal {0} opened in {1} (account {2}).',
  'só dá para encerrar ou assumir o agente principal de uma sessão': "only a session's main agent can be ended or taken over",
  'agente sem processo conhecido': 'agent has no known process',
  'a sessão não está mais aberta': 'the session is no longer open',
  'o processo não é mais desta sessão': 'the process no longer belongs to this session',
  'não consegui conferir o processo desta sessão (talvez já tenha encerrado)':
    "couldn't check this session's process (it may have already ended)",
  'o processo {0} não é mais esta sessão do Claude Code (registro antigo?)':
    'process {0} is no longer this Claude Code session (stale record?)',
  'Falha ao encerrar o terminal {0}: {1}': 'Failed to close terminal {0}: {1}',
  'terminal não encontrado': 'terminal not found',
  'o terminal já foi encerrado': 'the terminal has already been closed',
  'node-pty não instalado ({0})': 'node-pty not installed ({0})',
  'node-pty sem spawn()': 'node-pty has no spawn()',
  'node-pty não consegue abrir terminais ({0})': "node-pty can't open terminals ({0})",
  'node-pty abriu o terminal de teste, mas ele saiu com o código {0}': 'node-pty opened the test terminal, but it exited with code {0}',

  // server/pty/screen.ts
  '@xterm/headless sem Terminal ou SerializeAddon': '@xterm/headless has no Terminal or SerializeAddon',
  '@xterm/headless não instalado ({0})': '@xterm/headless not installed ({0})',

  // server/pty/winkill.ts
  'pid inválido': 'invalid pid',
  'início do processo desconhecido': 'unknown process start time',
  'o processo não é mais aquela sessão': 'the process is no longer that session',

  // server/sources/codex/history.ts
  'id de sessão inválido': 'invalid session id',
  'sessão não encontrada': 'session not found',
  'sessão compactada pelo Codex (.zst): ainda não dá para ler': "session compressed by Codex (.zst): can't be read yet",
  'Histórico do Codex: rollout ilegível ({0}).': 'Codex history: unreadable rollout ({0}).',

  // server/sources/codex/rollout.ts
  'Recebeu “{0}”': 'Received “{0}”',
  'Interagindo com um comando': 'Interacting with a command',
  'Executando código': 'Running code',
  'Atualizando o plano': 'Updating the plan',
  'Esperando os subagentes': 'Waiting on subagents',
  'Mensagem para um subagente': 'Message to a subagent',
  'Encerrando um subagente': 'Closing a subagent',
  'Pedindo permissões': 'Asking for permissions',
  '[imagem]': '[image]',
  'Código de saída {0}': 'Exit code {0}',

  // server/sources/codex/source.ts
  'Agente principal (Codex)': 'Main agent (Codex)',
  'Subagente (Codex)': 'Subagent (Codex)',
  'Codex: falha no ciclo de leitura: {0}': 'Codex: read cycle failed: {0}',
  'Codex: thread {0}: {1}': 'Codex: thread {0}: {1}',
  'Codex: há conversas compactadas (.jsonl.zst) que o Crew ainda não lê; elas ficam sem detalhes.':
    "Codex: there are compressed conversations (.jsonl.zst) that Crew can't read yet; they show no details.",
  'Codex: rollout de {0} ilegível ({1}).': 'Codex: unreadable rollout for {0} ({1}).',
  'Codex: não foi possível ler o início de um rollout ({0}).': "Codex: couldn't read the start of a rollout ({0}).",
  'Codex: evento de hook ignorado ({0}).': 'Codex: hook event ignored ({0}).',

  // server/sources/codex/terminal.ts
  'Conversa compactada': 'Conversation compacted',
  'Erro: {0}': 'Error: {0}',
  desconhecido: 'unknown',
  'Recusado pelo usuário': 'Denied by the user',
  'Código de saída {0}\n{1}': 'Exit code {0}\n{1}',
  Novo: 'New',
  Apagado: 'Deleted',
  Alterado: 'Modified',
  'A mudança não foi aplicada': "The change wasn't applied",

  // server/sources/history.ts
  'Histórico de sessões: transcript ilegível ({0}).': 'Session history: unreadable transcript ({0}).',

  // server/sources/registry.ts
  'pasta sessions/ não encontrada': 'sessions/ folder not found',
  'sessions/ ilegível ({0})': 'sessions/ unreadable ({0})',

  // server/sources/source.ts
  'Fonte de agentes {0}: falha ao iniciar ({1}).': 'Agent source {0}: failed to start ({1}).',
  'Fonte de agentes {0}: falha ao parar ({1}).': 'Agent source {0}: failed to stop ({1}).',
  'Histórico de sessões ({0}): falha ao listar ({1}).': 'Session history ({0}): failed to list ({1}).',

  // server/sources/tail.ts
  'Linha com mais de {0} MiB em {1} foi ignorada até a próxima quebra.': 'Line over {0} MiB in {1} skipped until the next line break.',

  // server/sources/terminal.ts
  '(sem rótulo)': '(no label)',
  '(sem título)': '(untitled)',
  'TodoWrite({0}/{1} concluídas)': 'TodoWrite({0}/{1} done)',
  'Resumo da conversa compactada': 'Compacted conversation summary',
  'Saída do comando': 'Command output',
  'Notificação de tarefa em segundo plano': 'Background task notification',
  'Tarefa em segundo plano concluída': 'Background task completed',
  'Tarefa em segundo plano falhou': 'Background task failed',
  'Tarefa em segundo plano interrompida': 'Background task interrupted',
  'Evento de tarefa em segundo plano': 'Background task event',
  'Recusado pelo usuário: {0}': 'Denied by the user: {0}',
  'Erro da API': 'API error',
  'Conversa compactada (/compact)': 'Conversation compacted (/compact)',
  ' — tentando de novo{0}': ' — retrying{0}',
  ' (até {0} vezes)': ' (up to {0} times)',
  'Erro da API{0}{1}': 'API error{0}{1}',
  Recapitulação: 'Recap',

  // server/sources/watcher.ts
  'Linha do transcript de {0} ignorada: {1}': 'Transcript line from {0} skipped: {1}',
  'Falha no ciclo de leitura: {0}': 'Read cycle failed: {0}',
  'Sessão {0}: {1}': 'Session {0}: {1}',
  'Agente {0}': 'Agent {0}',
  'Transcript da sessão {0} foi truncado/substituído; relendo.': 'Transcript of session {0} was truncated/replaced; rereading.',
  'Não foi possível ler o início de um transcript ({0}).': "Couldn't read the start of a transcript ({0}).",
  'Subagente {0} ignorado: {1}': 'Subagent {0} skipped: {1}',
  'Subagente {0}: {1}': 'Subagent {0}: {1}',

  // server/updates/checker.ts

  // scripts/codex-bridge.ts
  '--port precisa de um número entre 1 e 65535.': '--port needs a number between 1 and 65535.',
  'opção desconhecida: {0}\n\n{1}': 'unknown option: {0}\n\n{1}',

  // scripts/codex-install.ts
  'Aguardando resposta no Crew…': 'Waiting for an answer in Crew…',
  '"hooks" em formato desconhecido; nada foi alterado': '"hooks" in an unknown format; nothing was changed',
  '"hooks.{0}" em formato desconhecido; nada foi alterado': '"hooks.{0}" in an unknown format; nothing was changed',
  'já instalado': 'already installed',
  'instalado em {0}': 'installed in {0}',
};
