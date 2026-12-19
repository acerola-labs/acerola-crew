// English translations (client (pages, UI and world), part 3 of 6). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of client (pages, UI and world) (part 3 of 6), keyed by the original PT text. */
export const EN_CLIENT_3: Readonly<Record<string, string>> = {
  // client/src/ui/history.ts
  'Histórico de sessões': 'Session history',
  'Buscar por título, projeto ou conta': 'Search by title, project or account',
  'Buscar sessões por título, projeto ou conta': 'Search sessions by title, project or account',
  'Sessões recentes': 'Recent sessions',
  'Fechar histórico': 'Close history',
  'Últimos 7 dias, de todas as contas. Clique para ler a conversa no terminal.':
    'Last 7 days, all accounts. Click to read the conversation in the terminal.',
  'Histórico de sessões (últimos 7 dias)': 'Session history (last 7 days)',
  'Histórico de sessões: {0}': 'Session history: {0}',
  'Não foi possível carregar o histórico.': "Couldn't load the history.",
  'Não foi possível falar com o servidor.': "Couldn't reach the server.",
  'Carregando as sessões…': 'Loading sessions…',
  'Nenhuma sessão nos últimos 7 dias.': 'No sessions in the last 7 days.',
  'Nenhuma sessão encontrada para “{0}”.': 'No sessions found for “{0}”.',
  'Sessão sem título': 'Untitled session',
  aberta: 'open',
  'Ainda aberta: abre o terminal ao vivo do agente': "Still open: opens the agent's live terminal",
  'Encerrada: abre a conversa no terminal': 'Ended: opens the conversation in the terminal',
  'última atividade {0} às {1}': 'last activity {0} at {1}',

  // client/src/ui/hovertip.ts
  'há {0}': '{0} ago',

  // client/src/ui/create-ui.module.ts
  'Selecione um agente para seguir.': 'Select an agent to follow.',
  'Nenhum pedido de permissão ou pergunta para responder agora.': 'No permission requests or questions to answer right now.',
  'Selecione um agente para abrir o terminal.': 'Select an agent to open the terminal.',

  // client/src/ui/model.ts
  Concluído: 'Done',
  Saindo: 'Leaving',
  'Trabalhando…': 'Working…',
  'Precisa de você: {0}': 'Needs you: {0}',
  'Esperando o shell terminar': 'Waiting for the shell to finish',
  'Concluiu a tarefa': 'Finished the task',
  'Saindo do escritório': 'Leaving the office',
  'Aguardando instruções': 'Waiting for instructions',
  'Agente principal': 'Main agent',
  'segundo plano': 'background',
  'primeiro plano': 'foreground',
  'Esperando o comando terminar': 'Waiting for the command to finish',
  'Está parado num comando no terminal, esperando ele terminar para continuar o turno.':
    'Stuck on a terminal command, waiting for it to finish to continue the turn.',
  'Terminou o turno e está esperando {0} shells terminarem. A cada um que termina, o agente recebe o resultado.':
    'Finished the turn and is waiting for {0} shells to finish. As each one finishes, the agent gets its result.',
  'Terminou o turno e está esperando o shell terminar. Quando ele terminar, o agente recebe o resultado.':
    'Finished the turn and is waiting for the shell to finish. When it does, the agent gets the result.',
  'Comendo pipoca e assistindo ao terminal': 'Eating popcorn and watching the terminal',
  'Até 3 min: recosta na cadeira com um balde de pipoca e assiste ao terminal como se fosse um filme.':
    'Up to 3 min: leans back in the chair with a bucket of popcorn and watches the terminal like a movie.',
  'A pipoca acabou: girando na cadeira': 'Out of popcorn: spinning in the chair',
  'De 3 a 10 min: a pipoca acaba; braços cruzados, dedos batendo e, de vez em quando, um giro completo na cadeira.':
    'From 3 to 10 min: the popcorn runs out; arms crossed, fingers tapping and, now and then, a full spin in the chair.',
  'Já tem teia de aranha na cadeira': "There's a cobweb on the chair already",
  'Depois de 10 min: aparece uma teia de aranha na cadeira (ela cresce depois de 20 min) e escapa um bocejo.':
    'After 10 min: a cobweb appears on the chair (it grows after 20 min) and a yawn slips out.',
  'Cochilou esperando o shell': 'Dozed off waiting on the shell',
  'Depois de 25 min: cochila na mesa, coberto de teia.': 'After 25 min: naps at the desk, covered in cobwebs.',
  'atalho {0}': 'shortcut {0}',
  'atalhos {0} ou {1}': 'shortcuts {0} or {1}',

  // client/src/ui/movable.ts
  'Restaurar o tamanho': 'Restore size',
  'Expandir na tela toda': 'Expand to full screen',

  // client/src/ui/notify.ts
  'Crew — precisa de você': 'Crew — needs you',

  // client/src/ui/overlays.ts
  'Conectando ao escritório…': 'Connecting to the office…',
  'O servidor do Crew não responde. Confira se ele está rodando (npm run dev ou npm start); seguimos tentando.':
    "The Crew server isn't responding. Check that it's running (npm run dev or npm start); we'll keep trying.",
  'Não foi possível conectar ao servidor do Crew. Tentando de novo…': "Couldn't connect to the Crew server. Retrying…",
  'Ver demonstração': 'View demo',
  'O escritório está vazio': 'The office is empty',
  'Não foi possível ligar a demonstração.': "Couldn't start the demo.",
  'Tentar agora': 'Try now',
  'Sem conexão com o servidor do Crew há algum tempo. O escritório mostra o último estado conhecido.':
    'No connection to the Crew server for a while. The office shows the last known state.',
  'O servidor do Crew não responde. Confira se ele está rodando (npm run dev ou npm start).':
    "The Crew server isn't responding. Check that it's running (npm run dev or npm start).",
  ' Tentando reconectar…': ' Trying to reconnect…',
  ' Nova tentativa em {0} s.': ' Retrying in {0} s.',

  // client/src/ui/permission.ts
  'só nesta sessão': 'this session only',
  'neste projeto, só para você': 'in this project, just for you',
  'neste projeto, para todos (versionado)': 'in this project, for everyone (versioned)',
  'em todos os projetos': 'in all projects',
  'voltando ao terminal…': 'returning to the terminal…',
  'volta ao terminal em {0} s': 'returns to the terminal in {0} s',
  'volta ao terminal em menos de 1 min': 'returns to the terminal in under 1 min',
  'volta ao terminal em {0}': 'returns to the terminal in {0}',
  'No Codex, a aprovação só aparece no terminal depois que você responder aqui ou o prazo acabar.':
    'In Codex, the approval only shows up in the terminal after you answer here or the time runs out.',
  'Este subagente roda em segundo plano: o terminal só mostra o pedido depois que você responder aqui ou escolher “Responder no terminal”.':
    'This subagent runs in the background: the terminal only shows the request after you answer here or choose “Answer in terminal”.',
  recolher: 'collapse',
  Aprovado: 'Approved',
  Recusado: 'Denied',
  Respondido: 'Answered',
  'Devolvido ao terminal': 'Sent back to the terminal',
  'Para responder por aqui, abra o Crew por http://localhost (ou 127.0.0.1). Por enquanto, responda no terminal.':
    'To answer from here, open Crew at http://localhost (or 127.0.0.1). For now, answer in the terminal.',
  '✓ Aprovar': '✓ Approve',
  '✓ Responder': '✓ Answer',
  'Perguntas do agente': "Agent's questions",
  '✕ Recusar…': '✕ Deny…',
  'O Crew deixa este pedido de lado: vale o que você responder no terminal':
    'Crew sets this request aside: your answer in the terminal is what counts',
  'Responder no terminal': 'Answer in terminal',
  'Aprovar agora e não perguntar de novo: {0} ({1})': "Approve now and don't ask again: {0} ({1})",
  'Aprovar e não perguntar de novo:': "Approve and don't ask again:",
  'Motivo (opcional, vai para o agente). Ex.: use pnpm em vez de npm':
    'Reason (optional, goes to the agent). E.g.: use pnpm instead of npm',
  'Motivo da recusa (opcional)': 'Reason for denying (optional)',
  'Interromper o agente (ele para e espera você)': 'Interrupt the agent (it stops and waits for you)',
  Recusar: 'Deny',
  'Pergunta do agente': "Agent's question",
  'Pedido de permissão': 'Permission request',
  'Perguntas para você': 'Questions for you',
  'Pergunta para você': 'Question for you',
  'Pede permissão': 'Asks for permission',
  ' · subagente {0}': ' · subagent {0}',
  'Aqui ou no terminal: vale a primeira resposta{0}': 'Here or in the terminal: the first answer wins{0}',
  'Pedido feito às {0}. Sem resposta aqui até {1}, o Codex segue sem a decisão do escritório e pede a aprovação no terminal.':
    "Requested at {0}. With no answer here by {1}, Codex moves on without the office's decision and asks for approval in the terminal.",
  'Pedido feito às {0}. Sem resposta aqui até {1}, o Crew devolve o pedido ao terminal.':
    'Requested at {0}. With no answer here by {1}, Crew hands the request back to the terminal.',
  'Carregando os detalhes…': 'Loading details…',
  '+{0} {1} deste agente na fila': '+{0} {1} from this agent in the queue',
  pedido: 'request',
  pedidos: 'requests',
  'Não responder: o agente segue sem a resposta (com o motivo, se você escrever um)':
    "Don't answer: the agent continues without the answer (with the reason, if you write one)",
  'Recusar com um motivo (o Codex pede um)': 'Deny with a reason (Codex requires one)',
  'O Crew solta o pedido agora: o Codex mostra a aprovação no terminal':
    'Crew releases the request now: Codex shows the approval in the terminal',
  'Motivo (obrigatório no Codex, vai para o agente). Ex.: use pnpm em vez de npm':
    'Reason (required in Codex, goes to the agent). E.g.: use pnpm instead of npm',
  'Motivo (opcional, vai para o agente). Ex.: {0}': 'Reason (optional, goes to the agent). E.g.: {0}',
  'decida você, com o que for mais seguro': 'you decide, going with the safest option',
  'use pnpm em vez de npm': 'use pnpm instead of npm',
  'Motivo da recusa (obrigatório)': 'Reason for denying (required)',
  'Escreva o motivo: o Codex recusa só com um motivo': 'Write the reason: Codex only denies with a reason',
  'Enviando a resposta…': 'Sending the answer…',
  'Não foi possível falar com o Crew. Responda no terminal.': "Couldn't reach Crew. Answer in the terminal.",
  agente: 'agent',
  'Escreva a sua resposta': 'Write your answer',
  'Outra resposta para: {0}': 'Other answer for: {0}',
  'Escolha uma': 'Pick one',
  Outro: 'Other',
  'Mandar as respostas ao agente': 'Send the answers to the agent',
  'Responda todas as perguntas (no “Outro”, escreva a resposta)': 'Answer all the questions (for “Other”, write the answer)',
  'Detalhes técnicos': 'Technical details',
  'Explicação automática do Crew, sem modelo de IA': 'Automatic Crew explanation, no AI model',
  'Explicação refinada pelo Claude Code deste computador (CREW_EXPLICAR=claude)':
    'Explanation refined by Claude Code on this computer (CREW_EXPLICAR=claude)',

  // client/src/ui/provider.ts
  'Conta desconhecida': 'Unknown account',
  ' · plano {0}': ' · {0} plan',
  'Abra o Claude Code em qualquer projeto{0} e veja seu agente chegar.': 'Open Claude Code in any project{0} and watch your agent arrive.',
  'Abra o Claude Code{0} ou o Codex em qualquer projeto e veja seu agente chegar.':
    'Open Claude Code{0} or Codex in any project and watch your agent arrive.',
  'Pergunta antes de quase tudo': 'Asks before almost everything',
  'Pergunta quando precisa': 'Asks when needed',
  'Pergunta quando um comando falha': 'Asks when a command fails',
  'Nunca pergunta': 'Never asks',

  // client/src/ui/pty.ts
  'Fechar a janela (a sessão continua rodando)': 'Close the window (the session keeps running)',
  terminal: 'terminal',
  'Esta sessão está aberta em outro terminal': 'This session is open in another terminal',
  'Use "Assumir daqui" (no topo) para encerrar lá e continuar a mesma conversa nesta janela, podendo digitar.':
    'Use "Take over here" (at the top) to end it there and continue the same conversation in this window, with typing enabled.',
  Terminal: 'Terminal',
  'Sem terminal no timelapse': 'No terminal in the timelapse',
  'Terminal interativo desligado': 'Interactive terminal off',
  'Sessão encerrada.': 'Session ended.',
  encerrado: 'ended',
  'retomando…': 'resuming…',
  'iniciando…': 'starting…',
  'saiu do escritório': 'left the office',

  // client/src/ui/ptyapi.ts
  'o Crew não respondeu': "Crew didn't respond",

  // client/src/ui/ptypane.ts
  'Claude Code encerrado (código {0})': 'Claude Code exited (code {0})',
  'Claude Code encerrado': 'Claude Code exited',

  // client/src/ui/reply.ts
  'Resposta enviada.': 'Reply sent.',
  '“{0}” é do Claude Code; por aqui dá para responder com texto.': '“{0}” is a Claude Code action; from here you can only reply with text.',
  'Responder “{0}” — vai para a sessão como se você tivesse digitado': 'Reply “{0}” — goes to the session as if you had typed it',

  // client/src/ui/roomrename.ts
  'Nome da sala': 'Room name',
  'Enter salva · Esc cancela · vazio volta a “{0}”': 'Enter saves · Esc cancels · empty resets to “{0}”',
  'Sala renomeada para {0}.': 'Room renamed to {0}.',
  'A sala voltou ao nome da pasta.': 'The room is back to the folder name.',
  'Não deu: {0}': "Didn't work: {0}",

  // client/src/ui/rows.ts
  'ocioso {0}': 'idle {0}',
  'Ocioso há {0}': 'Idle for {0}',
  '{0}, há {1}': '{0}, for {1}',
  'agente principal': 'main agent',
  'subagente {0}': 'subagent {0}',

  // client/src/ui/settings-sound.ts
  Avisos: 'Alerts',
  'Sino quando alguém precisa de você; estalo quando uma tarefa termina.': 'A bell when someone needs you; a click when a task finishes.',
  Teclado: 'Keyboard',
  'Digitação baixinha de quem trabalha nas salas à vista.': 'Soft typing from whoever is working in the rooms in view.',
  Elevador: 'Elevator',
  '"Ding" quando alguém chega ou vai embora.': '"Ding" when someone arrives or leaves.',
  Rodas: 'Hangouts',
  'Pingue-pongue e fliperama no lounge.': 'Ping-pong and arcade games in the lounge.',
  'Volume dos sons': 'Sound volume',
  'Categorias de som': 'Sound categories',
  Volume: 'Volume',
  Tocar: 'Play',
  'Avisos: sino e estalo · Teclado: quem digita nas salas à vista · Elevador: chegadas e saídas · Rodas: pingue-pongue e fliperama.':
    'Alerts: bell and click · Keyboard: typing in the rooms in view · Elevator: arrivals and departures · Groups: ping-pong and arcade.',
  Sons: 'Sounds',
  'Sons do escritório': 'Office sounds',
  'Sintetizados no navegador e baixinhos. Com a aba oculta, só o sino de "precisa de você".':
    'Synthesized in the browser, and quiet. With the tab hidden, only the "needs you" bell.',
};
