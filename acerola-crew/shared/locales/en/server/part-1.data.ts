// English translations (server and scripts, part 1 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of server and scripts (part 1 of 4), keyed by the original PT text. */
export const EN_SERVER_1: Readonly<Record<string, string>> = {
  // server/accounts/service.ts
  'Falha ao detectar contas: {0}': 'Failed to detect accounts: {0}',
  'Falha ao ler o uso do statusline: {0}': 'Failed to read statusline usage: {0}',

  // server/codex/http.ts
  'Eventos do Codex: falha ao aplicar um evento ({0}).': 'Codex events: failed to apply an event ({0}).',

  // server/config.ts
  'CREW_BIND não chegou ao container, então a porta pode estar exposta na rede':
    "CREW_BIND didn't reach the container, so the port may be exposed on the network",
  'a porta está exposta na rede: CREW_BIND={0}': 'the port is exposed on the network: CREW_BIND={0}',
  'a porta está exposta na rede: CREW_HOST={0}': 'the port is exposed on the network: CREW_HOST={0}',
  'mesma trava do terminal: {0}': 'same lock as the terminal: {0}',

  // server/history/daystats.ts

  // server/history/timeline.ts

  // server/http/app.ts
  'agente não encontrado: só o agente principal de uma sessão aberta tem personagem editável':
    'agent not found: only the main agent of an open session has an editable character',
  'envie o corpo como JSON (Content-Type: application/json)': 'send the body as JSON (Content-Type: application/json)',
  'corpo grande demais': 'body too large',
  'JSON inválido': 'invalid JSON',
  'método não permitido': 'method not allowed',
  'esperado {name: texto de 1 a {0} caracteres, seed: inteiro de 0 a 4294967295, parts: peças da aparência}':
    'expected {name: text of 1 to {0} characters, seed: integer from 0 to 4294967295, parts: appearance parts}',
  'erro interno': 'internal error',
  'terminal desligado: ele só funciona com o Crew acessível apenas pelo próprio computador':
    'terminal disabled: it only works when Crew is reachable only from the computer running it',
  'o terminal só abre pelo próprio computador (http://localhost ou http://127.0.0.1)':
    'the terminal only opens from the computer running Crew (http://localhost or http://127.0.0.1)',
  'id inválido': 'invalid id',
  'responder pelo escritório desligado: só funciona com o Crew acessível apenas pelo próprio computador':
    'replying from the office disabled: it only works when Crew is reachable only from the computer running it',
  'pedidos de permissão só são respondidos pelo próprio computador (http://localhost ou http://127.0.0.1)':
    'permission requests can only be answered from the computer running Crew (http://localhost or http://127.0.0.1)',
  'terminal interativo desligado (veja o log do servidor)': 'interactive terminal disabled (see the server log)',
  'editar o personagem desligado: só funciona com o Crew acessível apenas pelo próprio computador':
    'character editing disabled: it only works when Crew is reachable only from the computer running it',
  'o personagem só é editado pelo próprio computador (http://localhost ou http://127.0.0.1)':
    'the character can only be edited from the computer running Crew (http://localhost or http://127.0.0.1)',
  'mensagens pelo escritório desligadas: só funcionam com o Crew acessível apenas pelo próprio computador (e sem CREW_MENSAGENS=0)':
    'messages from the office disabled: they only work when Crew is reachable only from the computer running it (and without CREW_MENSAGENS=0)',
  'mensagens só são mandadas pelo próprio computador (http://localhost ou http://127.0.0.1)':
    'messages can only be sent from the computer running Crew (http://localhost or http://127.0.0.1)',
  'agente não encontrado': 'agent not found',
  'renomear salas desligado: só funciona com o Crew acessível apenas pelo próprio computador':
    'room renaming disabled: it only works when Crew is reachable only from the computer running it',
  'renomear salas só pelo próprio computador (http://localhost)':
    'rooms can only be renamed from the computer running Crew (http://localhost)',
  'sala não encontrada': 'room not found',
  'rota desconhecida': 'unknown route',

  // server/http/guard.ts
  'Host não permitido: {0}. Abra o Crew por http://localhost (ou pelo IP) ':
    'Host not allowed: {0}. Open Crew at http://localhost (or by IP) ',
  'ou libere o nome em CREW_ALLOWED_HOSTS.': 'or allow the name in CREW_ALLOWED_HOSTS.',
  'Origem não permitida.': 'Origin not allowed.',
  'Envie o corpo como JSON (Content-Type: application/json).': 'Send the body as JSON (Content-Type: application/json).',

  // server/http/pty.ts
  'o terminal interativo só pode ser usado no próprio computador': 'the interactive terminal can only be used on the computer running Crew',
  'abra o Crew por http://localhost para usar o terminal interativo': 'open Crew at http://localhost to use the interactive terminal',
  'origem não permitida para o terminal interativo': 'origin not allowed for the interactive terminal',

  // server/http/sessions.ts
  'Histórico de sessões: falha ao listar ({0}).': 'Session history: failed to list ({0}).',
  'não foi possível listar as sessões': "couldn't list the sessions",
  'endereço inválido': 'invalid address',

  // server/http/static.ts
  'Método não permitido': 'Method not allowed',
  'Cliente não compilado. Rode "npm run build" (ou use "npm run dev").': 'Client not built. Run "npm run build" (or use "npm run dev").',
  'Caminho inválido': 'Invalid path',
  'Não encontrado': 'Not found',

  // server/http/stats.ts
  'parâmetro "{0}" repetido': 'repeated parameter "{0}"',
  'fuso inválido: use um nome IANA, ex.: America/Sao_Paulo': 'invalid time zone: use an IANA name, e.g. America/New_York',
  'fuso inválido': 'invalid time zone',
  'dia inválido: use AAAA-MM-DD (ex.: 2026-10-08)': 'invalid day: use YYYY-MM-DD (e.g. 2026-10-08)',
  'dia no futuro': 'day in the future',
  'o Crew guarda só os últimos {0} dias': 'Crew only keeps the last {0} days',
  'fonte inválida: use real ou demo': 'invalid source: use real or demo',
  'estatísticas indisponíveis': 'stats unavailable',
  'o modo demonstração está desligado': 'demo mode is off',
  'sem estatísticas para este dia': 'no stats for this day',

  // server/http/terminal.ts
  'Terminal: linha do transcript ignorada ({0}).': 'Terminal: transcript line ignored ({0}).',
  'terminais abertos demais (máximo de {0}); feche algum e tente de novo': 'too many open terminals (max {0}); close one and try again',
  'Terminal de {0}: não foi possível ler o transcript ({1}).': "Terminal for {0}: couldn't read the transcript ({1}).",
  'não foi possível ler o transcript': "couldn't read the transcript",
  'transcript do agente não encontrado': 'agent transcript not found',
  'Terminal de {0}: {1}': 'Terminal for {0}: {1}',

  // server/http/timeline.ts
  'dia inválido: use AAAA-MM-DD': 'invalid day: use YYYY-MM-DD',
  'nada gravado neste dia': 'nothing recorded on this day',

  // server/main.ts
  desligado: 'off',
  'desligado por CREW_PTY={0}': 'off via CREW_PTY={0}',
  'desligado (ligue com CREW_PTY=1)': 'off (turn it on with CREW_PTY=1)',
  'indisponível no Docker (rode com npm start)': 'unavailable in Docker (run with npm start)',
  'mesma trava do terminal ({0})': 'same lock as the terminal ({0})',
  'CREW_CLAUDE_BIN não encontrado no PATH ({0})': 'CREW_CLAUDE_BIN not found in PATH ({0})',
  'executável "claude" não encontrado no PATH (defina CREW_CLAUDE_BIN)': '"claude" executable not found in PATH (set CREW_CLAUDE_BIN)',
  'o executável do Claude Code não roda: {0} (confira o CREW_CLAUDE_BIN)':
    "the Claude Code executable doesn't run: {0} (check CREW_CLAUDE_BIN)",
  'Terminal interativo sem a tela completa ({0}): ao reconectar, modos como a colagem entre colchetes podem se perder.':
    'Interactive terminal without the full screen ({0}): on reconnect, modes like bracketed paste may be lost.',
  'Falha no relógio do escritório: {0}': 'Office clock failed: {0}',
  'Erro ao responder {0} {1}: {2}': 'Error responding to {0} {1}: {2}',
  'A porta {0} já está em uso (defina CREW_PORT para usar outra).': 'Port {0} is already in use (set CREW_PORT to use another one).',
  'Erro no servidor HTTP: {0}': 'HTTP server error: {0}',
  '🏢 Crew {0}{1}{2} em http://{3}:{4}': '🏢 Crew {0}{1}{2} at http://{3}:{4}',
  'Nenhuma pasta do Claude Code encontrada (defina CREW_CLAUDE_DIRS).': 'No Claude Code folder found (set CREW_CLAUDE_DIRS).',
  '{0} é uma pasta do Codex, não do Claude Code: fica fora das contas do Claude Code.':
    '{0} is a Codex folder, not a Claude Code one: it stays out of the Claude Code accounts.',
  '   Conta {0} ({1}): {2} sessão(ões) aberta(s) · uso: {3} · {4}': '   Account {0} ({1}): {2} open session(s) · usage: {3} · {4}',
  '   Codex: {0} conta(s), {1} sessão(ões) aberta(s).': '   Codex: {0} account(s), {1} open session(s).',
  '   Conta {0} do Codex ({1}): uso: {2} · {3}': '   Codex account {0} ({1}): usage: {2} · {3}',
  '   Codex: {0}.': '   Codex: {0}.',
  'nenhuma pasta do Codex encontrada (defina CREW_CODEX_DIRS)': 'no Codex folder found (set CREW_CODEX_DIRS)',
  'desligado (CREW_CODEX=0)': 'off (CREW_CODEX=0)',
  '   Modo demonstração ligado (agentes simulados misturados aos reais).':
    '   Demo mode on (simulated agents mixed in with the real ones).',
  '   Terminal: ligado (acesso só local).': '   Terminal: on (local access only).',
  '   Terminal: desligado ({0}).': '   Terminal: off ({0}).',
  '   Terminal interativo: ligado ({0}).': '   Interactive terminal: on ({0}).',
  '   Terminal interativo: {0}.': '   Interactive terminal: {0}.',
  '   Linha do tempo (timelapse): gravação desligada (CREW_TIMELINE).': '   Timeline (timelapse): recording off (CREW_TIMELINE).',
  '   Responder pelo escritório: {0}.': '   Reply from the office: {0}.',
  'desligado (mesma trava do terminal)': 'off (same lock as the terminal)',
  '   Mensagens pelo escritório: ligadas (precisa do plugin crew-mensagens: npm run mod:install).':
    '   Messages from the office: on (needs the crew-mensagens plugin: npm run mod:install).',
  '   Mensagens pelo escritório: desligadas ({0}).': '   Messages from the office: off ({0}).',
  '   Mensagens ao Codex: pelo codex queue ({0}).': '   Messages to Codex: via codex queue ({0}).',
  '   Mensagens ao Codex: pelo auxiliar do host (deixe npm run codex:bridge rodando no Mac).':
    '   Messages to Codex: via the host helper (keep npm run codex:bridge running on the Mac).',
  '   Mensagens ao Codex: sem o binário do Codex (codex no PATH ou CREW_CODEX_BIN); o auxiliar npm run codex:bridge também serve.':
    '   Messages to Codex: no Codex binary (codex in PATH or CREW_CODEX_BIN); the npm run codex:bridge helper also works.',
  'Encerrando ({0})…': 'Shutting down ({0})…',
  'Explicação dos pedidos refinada pelo Claude Code local (CREW_EXPLICAR=claude): usa o seu plano, uma chamada curta por pedido.':
    'Request explanations refined by the local Claude Code (CREW_EXPLICAR=claude): uses your plan, one short call per request.',
  'CREW_EXPLICAR=claude, mas o executável "claude" não foi encontrado: fica só a explicação automática.':
    'CREW_EXPLICAR=claude, but the "claude" executable was not found: only the automatic explanation remains.',
  'CREW_EXPLICAR={0} não é reconhecido (só "claude"): fica só a explicação automática.':
    'CREW_EXPLICAR={0} is not recognized (only "claude"): only the automatic explanation remains.',

  // server/legacy.ts

  // server/messages/codex.ts
  'id de thread do Codex inválido': 'invalid Codex thread id',
  'pasta da conta do Codex inválida': 'invalid Codex account folder',
  'o codex queue não respondeu em {0} s (a mensagem pode ter entrado na fila mesmo assim)':
    "codex queue didn't respond within {0} s (the message may have been queued anyway)",
  'não consegui rodar o Codex ({0})': "couldn't run Codex ({0})",
  'o codex queue falhou (código {0})': 'codex queue failed (code {0})',
  'a mensagem tem caracteres que não dá para mandar ao Codex': "the message has characters that can't be sent to Codex",

  // server/messages/http.ts
  'já há {0} mensagens esperando a entrega para este agente: espere a sessão buscar':
    'there are already {0} messages waiting for delivery to this agent: wait for the session to fetch them',
  'mensagem desconhecida: ela já foi resolvida há mais de 10 min ou o Crew reiniciou':
    'unknown message: it was resolved more than 10 min ago or Crew restarted',

  // server/messages/registry.ts
  'a sessão não buscou a mensagem: o plugin crew-mensagens está instalado e a sessão aberta?':
    "the session didn't fetch the message: is the crew-mensagens plugin installed and the session open?",
  'a sessão não confirmou a entrega': "the session didn't confirm delivery",
  'a sessão não aceitou a mensagem': "the session didn't accept the message",
  'a conversa do agente mudou (/clear ou /resume) antes da entrega': "the agent's conversation changed (/clear or /resume) before delivery",
  'não há como entregar ao Codex agora: rode o Crew fora do Docker com o `codex` no PATH (ou CREW_CODEX_BIN) ou, no Docker, deixe o npm run codex:bridge rodando no Mac':
    'no way to deliver to Codex right now: run Crew outside Docker with `codex` in PATH (or CREW_CODEX_BIN) or, in Docker, keep npm run codex:bridge running on the Mac',
  'o auxiliar do Codex não buscou a mensagem: o npm run codex:bridge está rodando no Mac?':
    "the Codex helper didn't fetch the message: is npm run codex:bridge running on the Mac?",
  'o Codex demorou demais com as mensagens anteriores a este agente': 'Codex took too long with the previous messages to this agent',
  'o auxiliar do Codex não confirmou a entrega': "the Codex helper didn't confirm delivery",
  'a pasta da conta do Codex deste agente é desconhecida': "this agent's Codex account folder is unknown",
  'o codex queue não aceitou a mensagem': "codex queue didn't accept the message",
  'subagentes não recebem mensagens: mande para o agente principal': "subagents don't receive messages: send it to the main agent",
  'o agente já saiu do escritório': 'the agent has already left the office',
  'a sessão não está com o plugin crew-mensagens conectado (npm run mod:install)':
    "the session doesn't have the crew-mensagens plugin connected (npm run mod:install)",
  'a mensagem está vazia': 'the message is empty',
  'a mensagem passa de 20.000 caracteres': 'the message exceeds 20,000 characters',
  'Mensagens: falha no relógio ({0}).': 'Messages: clock failed ({0}).',
  'esperado um objeto JSON ({})': 'expected a JSON object ({})',

  // server/model/names.ts

  // server/model/office.ts
  '⏳ {0} está esperando o shell em {1}{2}': '⏳ {0} is waiting on the shell in {1}{2}',
  'o trabalho': 'the work',
  '📦 {0} entregou {1} para {2}': '📦 {0} delivered {1} to {2}',
  'o agente principal': 'the main agent',
  '❓ {0} tem uma pergunta em {1}: {2}': '❓ {0} has a question in {1}: {2}',
  '🔐 {0} pede permissão em {1}: {2}': '🔐 {0} asks for permission in {1}: {2}',
  '✏️ {0} mudou de visual em {1}': '✏️ {0} got a new look in {1}',
  '✏️ {0} agora é {1} em {2}': '✏️ {0} is now {1} in {2}',
  '{0} já está no escritório em {1}': '{0} is already in the office, in {1}',
  '{0} já é o personagem de {1}': "{0} is already {1}'s character",

  // server/model/room-aliases.ts

  // server/permissions/codex.ts
  'Rede({0})': 'Network({0})',
  'Acessar a rede: {0}': 'Access the network: {0}',
  'Editando {0} arquivos': 'Editing {0} files',
  'Criando {0}': 'Creating {0}',
  'Apagando {0}': 'Deleting {0}',
  'Aplicando um patch': 'Applying a patch',
  'Pedindo mais permissões': 'Asking for more permissions',
  'Digitando num processo do terminal': 'Typing into a terminal process',

  // server/permissions/http.ts
  'pedido desconhecido': 'unknown request',
  'pedido desconhecido: já foi respondido, expirou ou foi respondido no terminal':
    'unknown request: already answered, expired, or answered in the terminal',
  'este pedido já foi respondido': 'this request has already been answered',
  'resposta que não serve para este pedido: pergunta se responde com "answer" (cada pergunta uma vez, com as opções dela); os outros pedidos, com "allow" ou "deny"':
    'response doesn\'t fit this request: questions are answered with "answer" (each question once, with its own options); other requests, with "allow" or "deny"',

  // server/permissions/explain-claude.ts
  'Argumentos (cortados):\n{0}': 'Arguments (truncated):\n{0}',
  'Explicação automática (melhore-a): {0}': 'Automatic explanation (improve it): {0}',
  'Ferramenta: {0}': 'Tool: {0}',
  'Responda com UMA frase em português do Brasil, simples e direta, de até 200 caracteres, começando com "O agente quer". Descreva arquivos e pastas em palavras (nome do arquivo e onde fica), nunca com o caminho inteiro. Não invente nada que não esteja abaixo. Não fale do risco. Não use markdown nem aspas.':
    "Answer with ONE sentence in English, simple and direct, up to 200 characters, starting with \"The agent wants to\". Describe files and folders in words (file name and where it is), never with the full path. Don't make up anything that isn't below. Don't mention the risk. Don't use markdown or quotes.",
  'Título técnico: {0}': 'Technical title: {0}',
  'Você explica, para uma pessoa que não é programadora, o que um agente de IA quer fazer no computador dela. Ela vai aprovar ou recusar pelo que você escrever.':
    'You explain, to a person who is not a programmer, what an AI agent wants to do on their computer. They will approve or decline based on what you write.',
  'tempo esgotado ({0} s)': 'timed out ({0} s)',
};
