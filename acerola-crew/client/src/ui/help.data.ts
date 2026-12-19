// Texts of the help dialog ("?"): legends of status and icons, shortcuts, social life, GitHub and the Codex.
import type { AgentStatus } from '../../../shared/types.type';
import { CODEX_LIVE_HINT } from './provider.module';
import { tr } from '../../../shared/i18n.module';

/** What each agent status looks like in the office. */
export const STATUS_HELP: [AgentStatus, string][] = [
  ['working', tr('Na mesa, digitando: está processando um pedido.')],
  ['waiting', tr('Mão levantada: espera uma resposta sua no terminal (permissão, pergunta ou escolha).')],
  ['shell', tr('Ampulheta sobre a cabeça: terminou o turno e fica na mesa esperando um shell terminar.')],
  ['idle', tr('Terminou o turno e circula pelo escritório até a próxima instrução.')],
  ['done', tr('Subagente que concluiu: entrega o resultado e vai embora.')],
  ['offline', tr('A sessão foi fechada: o personagem vai até o elevador e sai.')],
];

/** The icons of the activity lines and what they mean. */
export const ICON_HELP: [string, string][] = [
  ['📨', tr('Recebeu um pedido')],
  ['💭', tr('Pensando')],
  ['📖', tr('Lendo arquivo')],
  ['🔎', tr('Buscando no código')],
  ['✏️', tr('Editando')],
  ['📝', tr('Escrevendo arquivo')],
  ['💻', tr('Comando no terminal')],
  ['⏳', tr('Esperando um shell')],
  ['🧪', tr('Rodando testes')],
  ['🌐', tr('Pesquisando na web')],
  ['🗒️', tr('Organizando tarefas')],
  ['👥', tr('Chamando subagentes')],
  ['✋', tr('Precisa de você')],
  ['✅', tr('Concluiu')],
  ['❌', tr('Shell falhou')],
  ['🛑', tr('Shell interrompido')],
  ['⚠️', tr('Algo deu errado')],
];

/** Social-life rounds (whoever is idle joins the colleagues). */
export const SOCIAL_HELP: [string, string][] = [
  ['📺', tr('TV no lounge: futebol (comemoram o gol junto com a tela), novela ou desenho, com pipoca.')],
  ['🎮', tr('Videogame no sofá (melhor de 3) ou duelo nos fliperamas, com torcida.')],
  ['🏓', tr('Pingue-pongue até 5 pontos, com placar e torcida atrás da mesa.')],
  ['☕', tr('Papo na copa: pegam café e sentam para fofocar, contar piada e falar de trabalho.')],
  ['✊', tr('Jokenpô valendo moedinhas: jo-ken-pô, revelação, quem ganha leva o 🪙 (e quem perde pede revanche).')],
  ['💄', tr('Espelho do banheiro: se arrumam (batom, pente) e aparecem refletidos no vidro.')],
  [
    '🪙',
    tr(
      'Carteira: entram com 🪙100 (subagentes 🪙30), ganham 🪙10 por tarefa concluída, 🪙5 por pedido atendido e 🪙15 por entrega de subagente.',
    ),
  ],
];

/** GitHub events seen live in the sessions (gh, git push, the GitHub MCP). */
export const GITHUB_HELP: [string, string][] = [
  [
    '🎉',
    tr(
      'Festa: PR aberto ou mergeado, release publicada (ou CI verde depois de um alarme). Confete cai na sala, todos comemoram e uma faixa diz o motivo (~12 s).',
    ),
  ],
  [
    '🚨',
    tr(
      'Alarme: o CI ficou vermelho. Giroflex nos cantos da sala, chão avermelhado e um balão “!” sobre quem viu a falha, até um CI verde na sala (ou 10 min).',
    ),
  ],
  ['🚀', tr('Push: só o aviso e o feed, sem mexer na sala.')],
];

/** The Codex in the office: what differs from Claude Code (`like this` stretches become code). */
export const CODEX_HELP: string[] = [
  tr('Cada projeto aberto no Codex (no terminal ou no app) vira uma sala: a mesma do Claude Code naquela pasta, e os dois dividem a sala.'),
  tr('Os agentes do Codex têm o chip da conta vazado (só a borda na cor da conta) e o selo CODEX na etiqueta e nos detalhes.'),
  tr('{0} Sem os hooks, o escritório lê os arquivos de sessão do Codex: cada passo aparece quando termina.', [CODEX_LIVE_HINT]),
  tr(
    'Aprovar pelo escritório no `codex` do terminal (ligado ao daemon, o servidor em segundo plano da CLI), com o Crew no modo Node e o terminal do Crew ligado: o pedido aparece aqui e no terminal ao mesmo tempo, sem prazo, e vale a primeira resposta, daqui ou de lá. Há “Aprovar nesta sessão” (quando o Codex oferece), e recusar não pede motivo.',
  ),
  tr(
    'Aprovar pelo escritório nos demais casos (app, VS Code, CLI fora do daemon ou Crew no Docker), pelo hook: o pedido espera aqui por até 25 s (o padrão) e depois segue no terminal; recusar pede um motivo, e não há “não perguntar de novo”. Em nenhum dos dois há “interromper”.',
  ),
  tr(
    'Mensagens: entram na fila da sessão e viram o próximo prompt quando o Codex terminar o que está fazendo (até ~10 s). Com o Crew no Docker, deixe `npm run codex:bridge` rodando; no modo Node funciona sozinho.',
  ),
  tr('Perguntas do Codex são respondidas no próprio Codex.'),
  tr(
    'Uso: vem dos arquivos de sessão do Codex, sem instalar nada, e só se renova enquanto alguma sessão roda (por isso o cartão mostra a idade, ex.: “há 12 min”). O cartão mostra só os medidores que o plano tem (num plano só semanal, só a semana). “sem cota” quer dizer sem cota nem créditos para usar agora.',
  ),
  tr('Meu dia: o Codex conta tokens, mas não grava custo.'),
];

/** The end of the shell wait (the server marks it with a ✅ or ❌ activity). */
export const SHELL_END_HELP: [string, string][] = [
  ['🎉', tr('Terminou bem: levanta, comemora com confete e uma estrela.')],
  ['🌧️', tr('Falhou ou foi interrompido: nuvenzinha de chuva sobre a cabeça e ombros caídos.')],
];

/** Opening paragraph of the dialog. */
export const INTRO =
  tr(
    'Cada projeto aberto no Claude Code ou no Codex vira uma sala (os dois no mesmo projeto dividem a sala), e cada sessão aberta é um personagem com nome próprio. ',
  ) +
  tr('Subagentes chegam como colegas novos, trabalham na mesma sala e vão embora quando terminam. ') +
  tr('Quando a última sessão de uma sala é fechada, quem sai apaga a luz e a sala é desmontada.');

/** Lead paragraph of the shell-wait legend. */
export const SHELL_LEAD =
  tr(
    'Quando o agente termina o turno com um comando rodando em segundo plano (ou fica mais de 10 s parado num comando), ele não sai para passear: ',
  ) +
  tr(
    'fica na mesa com a ampulheta virando, o monitor mostra o progresso e um balão diz qual shell ele espera e há quanto tempo. Quanto mais demora…',
  );

/** Lead paragraph of the social-life legend. */
export const SOCIAL_LEAD =
  tr(
    'Quando dois ou mais agentes estão à toa (ociosos, ou esperando um shell há mais de 40 s), eles se juntam. Cada um tem 2 ou 3 traços de personalidade ',
  ) +
  tr('(competição, fofoca, vaidade, sonecas…), amizades e rivalidades, e isso decide o que preferem fazer, com quem e o que falam. ') +
  tr('Os detalhes do agente mostram a personalidade, a carteira e o extrato; as partidas e apostas aparecem no feed.');

/** Lead paragraph of the GitHub legend. */
export const GITHUB_LEAD =
  tr(
    'O que os agentes fazem no GitHub (gh pr create/merge, git push, gh run watch, gh pr checks, gh release create e o MCP do GitHub) vira aviso, ',
  ) +
  tr(
    'entra no feed e anima a sala do projeto. Só o que acontece ao vivo: o que já estava nos transcripts quando o Crew abriu fica só no histórico.',
  );

/** The bullets of the "Controls" section. */
export const CONTROLS_HELP: string[] = [
  tr('Arraste o escritório para mover a câmera e use a rolagem do mouse (ou pinça) para dar zoom.'),
  tr('Clique em um personagem ou sala para ver os detalhes; duplo clique aproxima a câmera.'),
  tr('Passe o mouse sobre um personagem para ver o que ele está fazendo.'),
  tr(
    'Nos detalhes de um agente, “Abrir terminal” mostra a conversa da sessão como no Claude Code (ou no Codex), ao vivo (precisa do acesso local, bind 127.0.0.1).',
  ),
  tr(
    'Com o plugin crew-mensagens (npm run mod:install), dá para mandar mensagens ao agente principal pelos detalhes dele ou pela caixa no rodapé do terminal: o texto entra na sessão como se você o tivesse digitado. Enter manda, Shift+Enter quebra a linha.',
  ),
  tr(
    '“Dispensar”, nos detalhes de um agente, tira o personagem do escritório quando você não vai mais mexer naquela sessão (a sessão continua aberta no Claude Code). Ele volta sozinho se ela fizer algo novo, e “Trazer de volta”, no fim da lista lateral, traz todos de uma vez. Vale só para esta página.',
  ),
  tr(
    'No terminal: busca (lupa ou Ctrl/⌘+F), filtro “Tudo / Só prompts / Sem ferramentas” e um botão de copiar em cada entrada. O relógio da barra superior abre o histórico das sessões dos últimos 7 dias, inclusive as já encerradas.',
  ),
  tr(
    'Com o mod do Crew instalado (npm run mod:install, que inclui o plugin de permissões), quem “pede permissão” mostra nos detalhes o comando ou a edição e os botões Aprovar, Recusar e Responder no terminal; quem faz uma pergunta mostra as opções (e um “Outro” para escrever) para responder por aqui. O diálogo continua no terminal: vale o que você responder primeiro.',
  ),
];

/** Keyboard shortcuts: the keys and what they do. */
export const SHORTCUTS: [string[], string][] = [
  [['/'], tr('Buscar agente, projeto ou conta')],
  [['F'], tr('Seguir o agente selecionado')],
  [['T'], tr('Abrir ou fechar o terminal do agente selecionado')],
  [['Ctrl+F'], tr('Com o terminal em foco: buscar na conversa (⌘F no Mac); Enter e Shift+Enter navegam')],
  [['L'], tr('Abrir ou fechar o timelapse do dia')],
  [['P'], tr('Ir até o próximo pedido de permissão ou pergunta para responder pelo escritório')],
  [['M'], tr('Meu dia: para onde foi o tempo (trabalhando, esperando você...)')],
  [['O', '0'], tr('Visão geral do prédio')],
  [['Esc'], tr('Fechar a busca do terminal, depois o terminal; depois, a gaveta e a seleção')],
  [['['], tr('Mostrar ou ocultar o painel lateral')],
  [[']'], tr('Mostrar ou ocultar o feed de atividade')],
  [['?'], tr('Abrir esta ajuda')],
  [['←', '↑', '→', '↓'], tr('Mover a câmera (também W A S D)')],
  [['+', '−'], tr('Aproximar e afastar')],
];

/** Color of the Claude Code account chip sample in the "accounts and usage" legend. */
export const SAMPLE_CLAUDE_COLOR = '#f08a3c'; // design-allow: visual sample of the account colors, which are data and not theme
/** Color of the Codex account chip sample in the "accounts and usage" legend. */
export const SAMPLE_CODEX_COLOR = '#a77bf3'; // design-allow: visual sample of the account colors, which are data and not theme
