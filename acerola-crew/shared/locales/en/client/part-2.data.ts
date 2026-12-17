// English translations (client (pages, UI and world), part 2 of 6). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of client (pages, UI and world) (part 2 of 6), keyed by the original PT text. */
export const EN_CLIENT_2: Readonly<Record<string, string>> = {
  // client/src/ui/drawer.ts
  Dispensar: 'Dismiss',
  'Tira o personagem do escritório desta página. A sessão continua aberta, e ele volta sozinho se ela fizer algo novo.':
    'Takes the character out of the office on this page. The session stays open, and they come back on their own if it does anything new.',
  'Copiado!': 'Copied!',
  'Não foi possível copiar': "Couldn't copy",
  concluída: 'completed',
  'em andamento': 'in progress',
  Comando: 'Command',
  'Copiar comando': 'Copy command',
  'Rodando há {0} (desde {1})': 'Running for {0} (since {1})',
  'Iniciado em {0} · id {1}': 'Started {0} · id {1}',
  '{0}, {1}, rodando há {2}': '{0}, {1}, running for {2}',
  Sala: 'Room',
  'Este agente já saiu do escritório.': 'This agent has already left the office.',
  'Câmera acompanha o agente (F)': 'Camera follows the agent (F)',
  Seguir: 'Follow',
  'Levar a câmera até o agente': 'Move the camera to the agent',
  Centralizar: 'Center',
  Anterior: 'Previous',
  Próximo: 'Next',
  'Abrir terminal': 'Open terminal',
  'Com o plugin crew-permissoes (npm run mod:install), dá para responder as perguntas por aqui.':
    'With the crew-permissoes plugin (npm run mod:install), you can answer questions from here.',
  'Esta pergunta só se responde no terminal: são {0} perguntas e o escritório mostra {1}.':
    'This question can only be answered in the terminal: there are {0} questions and the office shows {1}.',
  'Precisa de você': 'Needs you',
  'Shells rodando': 'Running shells',
  Detalhes: 'Details',
  Agora: 'Now',
  'Mandar mensagem': 'Send message',
  'Progresso das tarefas': 'Task progress',
  Tarefas: 'Tasks',
  'Nenhum subagente no momento.': 'No subagents right now.',
  Subagentes: 'Subagents',
  'Mostrar menos': 'Show less',
  'Linha do tempo': 'Timeline',
  'Chamadas de ferramenta': 'Tool calls',
  'Tokens de entrada': 'Input tokens',
  'Tokens de saída': 'Output tokens',
  'Custo estimado': 'Estimated cost',
  Linhas: 'Lines',
  'Subagentes disparados': 'Subagents launched',
  Modelo: 'Model',
  Permissões: 'Permissions',
  Sessão: 'Session',
  'Copiar id da sessão': 'Copy session id',
  Início: 'Start',
  Duração: 'Duration',
  Execução: 'Execution',
  Estatísticas: 'Stats',
  'plano {0}': '{0} plan',
  '{0}\nClique para ver a sala': '{0}\nClick to view the room',
  'Desde {0}': 'Since {0}',
  'ao Codex{0}': 'Codex{0}',
  'ao terminal da {0}': 'the {0} terminal',
  'Vá {0} em {1} para responder{2}': 'Go to {0} in {1} to reply{2}',
  'seu projeto': 'your project',
  'Próxima fase em {0}': 'Next phase in {0}',
  'Quanto falta para o personagem mudar o que faz enquanto espera (veja a Ajuda)':
    'Time left until the character changes what it does while waiting (see Help)',
  'Nenhum ativo agora ({0} nesta sessão).': 'None active right now ({0} in this session).',
  disparado: 'launched',
  disparados: 'launched',
  'Nenhum subagente disparado ainda.': 'No subagents launched yet.',
  Responsável: 'Main agent',
  'O agente principal já não está no escritório.': 'The main agent is no longer in the office.',
  'Mostrar mais {0}': 'Show {0} more',
  'Pode escolher mais de uma': 'You can pick more than one',
  interativo: 'interactive',
  'ao vivo': 'live',
  'em outro terminal': 'in another terminal',
  'Fechar terminal': 'Close terminal',
  'Fechar o terminal (T)': 'Close the terminal (T)',
  'Sem terminal no timelapse: a conversa é a de agora, não a do momento reproduzido.':
    'No terminal in timelapse: the conversation is the current one, not the one from the replayed moment.',
  'O agente já saiu do escritório.': 'The agent has already left the office.',
  'Ver a conversa desta sessão como no {0}, ao vivo{1} (T)': "View this session's conversation as in {0}, live{1} (T)",
  'terminal do Claude Code': 'the Claude Code terminal',
  '; "Assumir daqui" continua nela aqui': '; "Take over here" continues it here',
  'Abrir o terminal desta sessão, que roda aqui no Crew (T)': "Open this session's terminal, which runs here in Crew (T)",
  'Abrir o terminal: a sessão roda em outro terminal; dá para assumir daqui (T)':
    'Open the terminal: the session runs in another terminal; you can take over here (T)',
  Aprovações: 'Approvals',
  'Em segundo plano': 'In the background',
  'Renomear sala': 'Rename room',
  'Levar a câmera até a sala': 'Move the camera to the room',
  'Esta sala foi fechada: todos os agentes saíram.': 'This room was closed: all agents have left.',
  'Ninguém na sala agora.': 'No one in the room right now.',
  Agentes: 'Agents',
  'Progresso das tarefas da sala': 'Room task progress',
  'Atividade recente': 'Recent activity',
  'Copiar caminho': 'Copy path',
  'Fechar detalhes (Esc)': 'Close details (Esc)',
  Subagente: 'Subagent',
  Agente: 'Agent',

  // client/src/ui/feed.ts
  'Eventos recentes': 'Recent events',
  'Os eventos dos agentes aparecem aqui assim que acontecem.': 'Agent events show up here as soon as they happen.',
  'Feed de atividade': 'Activity feed',
  Atividade: 'Activity',
  '1 nova': '1 new',
  '{0} novas': '{0} new',
  'Nenhum evento das contas selecionadas.': 'No events from the selected accounts.',
  'Sem {0} (filtro da barra lateral)': 'Hiding {0} (sidebar filter)',
  'Recolher feed ( ] )': 'Collapse feed ( ] )',
  'Abrir feed ( ] )': 'Open feed ( ] )',

  // client/src/ui/format.ts
  agora: 'now',
  'há {0} s': '{0} s ago',
  'há {0} min': '{0} min ago',
  'há {0} h': '{0} h ago',
  'há {0} d': '{0} d ago',
  'em menos de 1 min': 'in less than 1 min',
  'às {0}': 'at {0}',
  'amanhã às {0}': 'tomorrow at {0}',
  renovada: 'renewed',
  'renovada depois da última leitura (uso atual desconhecido)': 'renewed since the last reading (current usage unknown)',
  '{0}% usado': '{0}% used',
  'amanhã, {0}': 'tomorrow, {0}',
  '{0}% usado · reinicia {1} ({2})': '{0}% used · resets {1} ({2})',
  'Padrão (pergunta)': 'Default (asks)',
  'Aceita edições': 'Accepts edits',
  'Modo plano': 'Plan mode',
  'Sem confirmações': 'No confirmations',
  'Não pergunta': "Doesn't ask",
  Automático: 'Automatic',

  // client/src/ui/help.ts
  '“Dispensar”, nos detalhes de um agente, tira o personagem do escritório quando você não vai mais mexer naquela sessão (a sessão continua aberta no Claude Code). Ele volta sozinho se ela fizer algo novo, e “Trazer de volta”, no fim da lista lateral, traz todos de uma vez. Vale só para esta página.':
    "“Dismiss”, in an agent's details, takes the character out of the office when you are done with that session (the session stays open in Claude Code). They come back on their own if it does anything new, and “Bring back”, at the bottom of the side list, brings everyone back at once. It only applies to this page.",
  'Na mesa, digitando: está processando um pedido.': 'At the desk, typing: processing a request.',
  'Mão levantada: espera uma resposta sua no terminal (permissão, pergunta ou escolha).':
    'Hand raised: waiting for your answer in the terminal (permission, question or choice).',
  'Ampulheta sobre a cabeça: terminou o turno e fica na mesa esperando um shell terminar.':
    'Hourglass overhead: finished its turn and stays at the desk waiting for a shell to finish.',
  'Terminou o turno e circula pelo escritório até a próxima instrução.':
    'Finished its turn and wanders around the office until the next instruction.',
  'Subagente que concluiu: entrega o resultado e vai embora.': 'Subagent that finished: hands over the result and leaves.',
  'A sessão foi fechada: o personagem vai até o elevador e sai.': 'The session was closed: the character walks to the elevator and leaves.',
  'Recebeu um pedido': 'Got a request',
  Pensando: 'Thinking',
  'Lendo arquivo': 'Reading a file',
  'Buscando no código': 'Searching the code',
  Editando: 'Editing',
  'Escrevendo arquivo': 'Writing a file',
  'Comando no terminal': 'Terminal command',
  'Esperando um shell': 'Waiting on a shell',
  'Rodando testes': 'Running tests',
  'Pesquisando na web': 'Searching the web',
  'Organizando tarefas': 'Organizing tasks',
  'Chamando subagentes': 'Calling subagents',
  Concluiu: 'Done',
  'Shell falhou': 'Shell failed',
  'Shell interrompido': 'Shell interrupted',
  'Algo deu errado': 'Something went wrong',
  'TV no lounge: futebol (comemoram o gol junto com a tela), novela ou desenho, com pipoca.':
    'TV in the lounge: soccer (they cheer the goal along with the screen), soap opera or cartoons, with popcorn.',
  'Videogame no sofá (melhor de 3) ou duelo nos fliperamas, com torcida.':
    'Video games on the couch (best of 3) or a duel at the arcade machines, with a cheering crowd.',
  'Pingue-pongue até 5 pontos, com placar e torcida atrás da mesa.': 'Ping-pong to 5 points, with a scoreboard and fans behind the table.',
  'Papo na copa: pegam café e sentam para fofocar, contar piada e falar de trabalho.':
    'Chat in the kitchen: they grab coffee and sit down to gossip, tell jokes and talk shop.',
  'Jokenpô valendo moedinhas: jo-ken-pô, revelação, quem ganha leva o 🪙 (e quem perde pede revanche).':
    'Rock-paper-scissors for coins: rock, paper, scissors, reveal, the winner takes the 🪙 (and the loser asks for a rematch).',
  'Espelho do banheiro: se arrumam (batom, pente) e aparecem refletidos no vidro.':
    'Bathroom mirror: they freshen up (lipstick, comb) and show up reflected in the glass.',
  'Carteira: entram com 🪙100 (subagentes 🪙30), ganham 🪙10 por tarefa concluída, 🪙5 por pedido atendido e 🪙15 por entrega de subagente.':
    'Wallet: they arrive with 🪙100 (subagents 🪙30), earn 🪙10 per completed task, 🪙5 per handled request and 🪙15 per subagent delivery.',
  'Festa: PR aberto ou mergeado, release publicada (ou CI verde depois de um alarme). Confete cai na sala, todos comemoram e uma faixa diz o motivo (~12 s).':
    'Party: PR opened or merged, release published (or CI green after an alarm). Confetti falls in the room, everyone celebrates and a banner says why (~12 s).',
  'Alarme: o CI ficou vermelho. Giroflex nos cantos da sala, chão avermelhado e um balão “!” sobre quem viu a falha, até um CI verde na sala (ou 10 min).':
    "Alarm: CI went red. Flashing beacons in the room's corners, a reddish floor and a “!” bubble over whoever saw the failure, until a green CI in the room (or 10 min).",
  'Push: só o aviso e o feed, sem mexer na sala.': 'Push: just the notice and the feed, nothing changes in the room.',
  'Cada projeto aberto no Codex (no terminal ou no app) vira uma sala: a mesma do Claude Code naquela pasta, e os dois dividem a sala.':
    'Each project open in Codex (in the terminal or the app) becomes a room: the same one as Claude Code for that folder, and the two share the room.',
  'Os agentes do Codex têm o chip da conta vazado (só a borda na cor da conta) e o selo CODEX na etiqueta e nos detalhes.':
    'Codex agents have a hollow account chip (only the border in the account color) and the CODEX badge on the label and in the details.',
  '{0} Sem os hooks, o escritório lê os arquivos de sessão do Codex: cada passo aparece quando termina.':
    "{0} Without the hooks, the office reads Codex's session files: each step shows up when it finishes.",
  'Perguntas do Codex são respondidas no próprio Codex.': 'Codex questions are answered in Codex itself.',
  'Meu dia: o Codex conta tokens, mas não grava custo.': "My day: Codex counts tokens but doesn't record cost.",
  'Terminou bem: levanta, comemora com confete e uma estrela.': 'Finished well: stands up, celebrates with confetti and a star.',
  'Falhou ou foi interrompido: nuvenzinha de chuva sobre a cabeça e ombros caídos.':
    'Failed or was interrupted: a little rain cloud overhead and slumped shoulders.',
  'Cada projeto aberto no Claude Code ou no Codex vira uma sala (os dois no mesmo projeto dividem a sala), e cada sessão aberta é um personagem com nome próprio. ':
    'Each project open in Claude Code or Codex becomes a room (both on the same project share the room), and each open session is a character with its own name. ',
  'Subagentes chegam como colegas novos, trabalham na mesma sala e vão embora quando terminam. ':
    "Subagents arrive as new coworkers, work in the same room and leave when they're done. ",
  'Quando a última sessão de uma sala é fechada, quem sai apaga a luz e a sala é desmontada.':
    "When a room's last session closes, whoever leaves turns off the light and the room is taken down.",
  'Buscar agente, projeto ou conta': 'Search for an agent, project or account',
  'Seguir o agente selecionado': 'Follow the selected agent',
  'Abrir ou fechar o terminal do agente selecionado': "Open or close the selected agent's terminal",
  'Com o terminal em foco: buscar na conversa (⌘F no Mac); Enter e Shift+Enter navegam':
    'With the terminal focused: search the conversation (⌘F on Mac); Enter and Shift+Enter navigate',
  'Abrir ou fechar o timelapse do dia': "Open or close the day's timelapse",
  'Ir até o próximo pedido de permissão ou pergunta para responder pelo escritório':
    'Go to the next permission request or question to answer from the office',
  'Meu dia: para onde foi o tempo (trabalhando, esperando você...)': 'My day: where the time went (working, waiting on you...)',
  'Visão geral do prédio': 'Building overview',
  'Fechar a busca do terminal, depois o terminal; depois, a gaveta e a seleção':
    'Close the terminal search, then the terminal; then the details panel and the selection',
  'Mostrar ou ocultar o painel lateral': 'Show or hide the sidebar',
  'Mostrar ou ocultar o feed de atividade': 'Show or hide the activity feed',
  'Abrir esta ajuda': 'Open this help',
  'Mover a câmera (também W A S D)': 'Move the camera (also W A S D)',
  'Aproximar e afastar': 'Zoom in and out',
  'Fechar ajuda': 'Close help',
  'Como ler o escritório': 'How to read the office',
  Atividades: 'Activities',
  Controles: 'Controls',
  'Arraste o escritório para mover a câmera e use a rolagem do mouse (ou pinça) para dar zoom.':
    'Drag the office to move the camera and use the mouse wheel (or pinch) to zoom.',
  'Clique em um personagem ou sala para ver os detalhes; duplo clique aproxima a câmera.':
    'Click a character or room to see its details; double-click zooms the camera in.',
  'Passe o mouse sobre um personagem para ver o que ele está fazendo.': "Hover over a character to see what they're doing.",
  'Nos detalhes de um agente, “Abrir terminal” mostra a conversa da sessão como no Claude Code (ou no Codex), ao vivo (precisa do acesso local, bind 127.0.0.1).':
    "In an agent's details, “Open terminal” shows the session's conversation as in Claude Code (or Codex), live (requires local access, bind 127.0.0.1).",
  'Com o plugin crew-mensagens (npm run mod:install), dá para mandar mensagens ao agente principal pelos detalhes dele ou pela caixa no rodapé do terminal: o texto entra na sessão como se você o tivesse digitado. Enter manda, Shift+Enter quebra a linha.':
    'With the crew-mensagens plugin (npm run mod:install), you can send messages to the main agent from its details or from the box at the bottom of the terminal: the text enters the session as if you had typed it. Enter sends, Shift+Enter adds a line break.',
  'No terminal: busca (lupa ou Ctrl/⌘+F), filtro “Tudo / Só prompts / Sem ferramentas” e um botão de copiar em cada entrada. O relógio da barra superior abre o histórico das sessões dos últimos 7 dias, inclusive as já encerradas.':
    'In the terminal: search (magnifier or Ctrl/⌘+F), the “All / Prompts only / No tools” filter and a copy button on each entry. The clock in the top bar opens the history of sessions from the last 7 days, including ended ones.',
  'Com o mod do Crew instalado (npm run mod:install, que inclui o plugin de permissões), quem “pede permissão” mostra nos detalhes o comando ou a edição e os botões Aprovar, Recusar e Responder no terminal; quem faz uma pergunta mostra as opções (e um “Outro” para escrever) para responder por aqui. O diálogo continua no terminal: vale o que você responder primeiro.':
    'With the Crew mod installed (npm run mod:install, which includes the permissions plugin), an agent that “asks for permission” shows the command or edit in its details, along with the Approve, Deny and Answer in terminal buttons; an agent that asks a question shows the options (and an “Other” to write your own) so you can answer from here. The dialog stays open in the terminal: whichever answer comes first wins.',
  'Quando o agente termina o turno com um comando rodando em segundo plano (ou fica mais de 10 s parado num comando), ele não sai para passear: ':
    "When the agent ends its turn with a command running in the background (or sits on a command for more than 10 s), it doesn't wander off: ",
  'fica na mesa com a ampulheta virando, o monitor mostra o progresso e um balão diz qual shell ele espera e há quanto tempo. Quanto mais demora…':
    "it stays at its desk with the hourglass turning, the monitor shows the progress and a bubble says which shell it's waiting on and for how long. The longer it takes…",
  'Vida social': 'Social life',
  'Quando dois ou mais agentes estão à toa (ociosos, ou esperando um shell há mais de 40 s), eles se juntam. Cada um tem 2 ou 3 traços de personalidade ':
    'When two or more agents have nothing to do (idle, or waiting on a shell for more than 40 s), they get together. Each one has 2 or 3 personality traits ',
  '(competição, fofoca, vaidade, sonecas…), amizades e rivalidades, e isso decide o que preferem fazer, com quem e o que falam. ':
    "(competition, gossip, vanity, naps…), friendships and rivalries, and that decides what they'd rather do, with whom and what they talk about. ",
  'Os detalhes do agente mostram a personalidade, a carteira e o extrato; as partidas e apostas aparecem no feed.':
    "The agent's details show its personality, wallet and statement; matches and bets show up in the feed.",
  'GitHub no escritório': 'GitHub in the office',
  'O que os agentes fazem no GitHub (gh pr create/merge, git push, gh run watch, gh pr checks, gh release create e o MCP do GitHub) vira aviso, ':
    'What agents do on GitHub (gh pr create/merge, git push, gh run watch, gh pr checks, gh release create and the GitHub MCP) becomes a notice, ',
  'entra no feed e anima a sala do projeto. Só o que acontece ao vivo: o que já estava nos transcripts quando o Crew abriu fica só no histórico.':
    "goes into the feed and livens up the project's room. Only what happens live: anything already in the transcripts when Crew opened stays in the history only.",
  'Contas e uso': 'Accounts and usage',
  'O chip colorido com a letra (C, D…) mostra de qual conta do Claude Code é cada agente: cada atalho de terminal usa uma pasta de configuração diferente.':
    'The colored chip with the letter (C, D…) shows which Claude Code account each agent belongs to: each terminal shortcut uses a different config folder.',
  ' Conta do Claude Code · ': ' Claude Code account · ',
  ' Conta do Codex (chip vazado, com o selo CODEX onde há espaço).':
    " Codex account (outlined chip, with the CODEX badge where there's room).",
  'Números antigos ficam acinzentados com a idade ao lado (ex.: “há 3 h”); uma janela que já reiniciou desde a leitura mostra “—” e “renovada”.':
    'Old numbers are grayed out with their age next to them (e.g. “3 h ago”); a window that has reset since the reading shows “—” and “renewed”.',
  'Para ver o uso de uma conta (“sem dados de uso”), em ordem de preferência:':
    "To see an account's usage (“no usage data”), in order of preference:",
  'Conta {0}': 'Account {0}',
};
