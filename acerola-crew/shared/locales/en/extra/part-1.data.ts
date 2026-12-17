// English translations (later additions (deliveries, dictation, spawn, remote access, Crew World), part 1 of 4). Key = original PT text exactly as passed to tr(); value = English.
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// Merged with the other parts by en.data.ts.

/** The English translations of later additions (deliveries, dictation, spawn, remote access, Crew World) (part 1 of 4), keyed by the original PT text. */
export const EN_EXTRA_1: Readonly<Record<string, string>> = {
  // client/src/ui/drawer.ts and daystats.ts (interactive terminal and "My day" texts)
  'Nova sessão': 'New session',
  'Abre um Claude Code novo nesta pasta, num terminal interativo': 'Opens a new Claude Code in this folder, in an interactive terminal',
  'em {0}': 'in {0}',

  // client/src/ui/deliveries.ts
  ARQ: 'FILE',
  Fechar: 'Close',
  Pedido: 'Request',
  '{0} de {1}': '{0} of {1}',

  // client/src/ui/dictation.ts
  'Ditado em português: confira o texto.': 'Dictated in Portuguese: check the text.',
  'Ditado em inglês: confira o texto.': 'Dictated in English: check the text.',
  'Ditado em espanhol: confira o texto.': 'Dictated in Spanish: check the text.',
  'Ditado pronto: confira o texto.': 'Dictation ready: check the text.',
  'não deu para ler a gravação': "couldn't read the recording",
  Ditar: 'Dictate',
  'Ditar (português ou inglês, o idioma é detectado sozinho)': 'Dictate (Portuguese or English, the language is detected automatically)',
  'Este navegador não deixa gravar áudio aqui (precisa de HTTPS).': "This browser won't record audio here (HTTPS required).",
  'Sem permissão para o microfone: libere nas configurações do navegador e tente de novo.':
    'No microphone permission: allow it in the browser settings and try again.',
  'Não deu para abrir o microfone.': "Couldn't open the microphone.",
  'Este navegador não grava áudio.': "This browser can't record audio.",
  'Gravando… toque no microfone de novo para parar.': 'Recording… tap the microphone again to stop.',
  'Gravando… fale em português ou inglês e toque em Parar.': 'Recording… speak Portuguese or English and tap Stop.',
  'Parar {0}': 'Stop {0}',
  'Não ouvi nada: tente de novo, mais perto do microfone.': "I didn't hear anything: try again, closer to the microphone.",
  'Transcrevendo no computador…': 'Transcribing on the computer…',
  'o computador não respondeu a tempo': "the computer didn't respond in time",
  'Não entendi nada na gravação: tente de novo.': "I couldn't make out anything in the recording: try again.",
  'Ditado falhou: {0}': 'Dictation failed: {0}',
  'Parar o ditado': 'Stop dictation',
  Transcrevendo: 'Transcribing',
  'Transcrevendo…': 'Transcribing…',

  // client/src/ui/drawer.ts

  // client/src/ui/settings.ts

  // client/src/ui/spawn.ts
  'não deu para ler o arquivo': "couldn't read the file",
  'Projetos recentes': 'Recent projects',
  '+ Outra pasta': '+ Other folder',
  'Caminho da pasta': 'Folder path',
  'O que o agente deve fazer (opcional)': 'What the agent should do (optional)',
  'Anexar imagens ou arquivos ao pedido': 'Attach images or files to the request',
  Anexar: 'Attach',
  Anexos: 'Attachments',
  Começar: 'Start',
  'Novo agente': 'New agent',
  'Começa na hora uma sessão do Claude Code em segundo plano no computador, na pasta escolhida; as permissões chegam aqui. Pasta que o Claude Code ainda não conhece abre no app do Claude e espera o Enter lá. Anexos vão para ~/.crew/attachments e o pedido leva os caminhos.':
    "Instantly starts a Claude Code session in the background on the computer, in the chosen folder; permissions come here. A folder Claude Code doesn't know yet opens in the Claude app and waits for Enter there. Attachments go to ~/.crew/attachments and the request includes their paths.",
  'No máximo {0} anexos por pedido.': 'At most {0} attachments per request.',
  '{0} passa de {1} MB.': '{0} is over {1} MB.',
  'Tirar {0}': 'Remove {0}',
  'Espere o ditado terminar.': 'Wait for the dictation to finish.',
  'Escolha o projeto.': 'Choose the project.',
  'Enviando anexos ({0} de {1})…': 'Sending attachments ({0} of {1})…',
  'Enviando o anexo…': 'Sending the attachment…',
  'Começando no computador…': 'Starting on the computer…',
  'Rodando: a sessão já começou no computador e aparece no escritório em instantes.':
    'Running: the session has started on the computer and will show up in the office in a moment.',
  'Abri no app do Claude: aperte Enter lá para começar. Não rodou sozinho: {0}.':
    "Opened in the Claude app: press Enter there to start. It didn't run on its own: {0}.",
  'Abri no app do Claude: aperte Enter lá para começar.': 'Opened in the Claude app: press Enter there to start.',
  'Agente novo rodando.': 'New agent running.',
  'Agente novo aberto no app do Claude.': 'New agent opened in the Claude app.',
  'Não abriu: {0}': "Didn't open: {0}",
  'O computador não confirmou a abertura.': "The computer didn't confirm it opened.",

  // client/src/ui/terminal.ts
  '{0} · responda no Codex: este pedido não chegou ao Crew ou passou do tempo de espera':
    "{0} · answer in Codex: this request didn't reach Crew or timed out",
  '{0} · responda no Claude Code: este pedido não chegou ao Crew ou passou do tempo de espera':
    "{0} · answer in Claude Code: this request didn't reach Crew or timed out",

  // client/src/ui/topbar.ts
  'Novo agente: começa uma sessão do Claude Code no computador': 'New agent: starts a Claude Code session on the computer',

  // server/deliveries/deliveries.ts
  'Tela capturada pelo agente': 'Screenshot taken by the agent',

  // server/deliveries/fetcher.ts
  'arquivo não encontrado': 'file not found',
  'o auxiliar do computador (npm run codex:bridge) não está rodando': "the computer's helper (npm run codex:bridge) isn't running",
  'arquivos demais sendo buscados: tente de novo': 'too many files being fetched: try again',
  'o computador não leu o arquivo': "the computer couldn't read the file",
  'arquivo ilegível': 'unreadable file',

  // server/deliveries/files.ts
  'caminho inválido': 'invalid path',
  'tipo de arquivo que não se mostra aqui': "file type that can't be shown here",
  'arquivo protegido': 'protected file',
  'não é um arquivo': 'not a file',
  'arquivo grande demais para ver aqui': 'file too large to view here',

  // server/dictation/dictation.ts
  'formato de áudio desconhecido': 'unknown audio format',
  'áudio ilegível': 'unreadable audio',
  'gravação curta demais': 'recording too short',
  'gravação longa demais (até uns 3 minutos)': 'recording too long (up to about 3 minutes)',
  'ditado indisponível: o Whisper não está instalado no computador ou o auxiliar (npm run codex:bridge) parou':
    "dictation unavailable: Whisper isn't installed on the computer or the helper (npm run codex:bridge) stopped",
  'ditados demais esperando: aguarde o anterior': 'too many dictations waiting: wait for the previous one',
  'o auxiliar não transcreveu': "the helper didn't transcribe",
  'áudio perdido': 'audio lost',
  'o Whisper falhou': 'Whisper failed',
  'o auxiliar do computador não buscou o áudio': "the computer's helper didn't fetch the audio",
  'a transcrição demorou demais': 'transcription took too long',

  // server/dictation/whisper.ts
  'um modelo multilíngue do Whisper (ggml-small.bin ou ggml-base.bin em ~/.local/share/whisper)':
    'a multilingual Whisper model (ggml-small.bin or ggml-base.bin in ~/.local/share/whisper)',
  falhou: 'failed',
  'não deu para ler o áudio ({0})': "couldn't read the audio ({0})",
  'o Whisper falhou ({0})': 'Whisper failed ({0})',

  // server/http/app.ts
  'esperado {enabled: boolean}': 'expected {enabled: boolean}',
  'novo agente pelo escritório desligado': 'new agent from the office disabled',
  'agentes novos só são abertos pelo próprio computador (http://localhost)':
    'new agents can only be opened from the computer running Crew (http://localhost)',
  'anexos desligados': 'attachments disabled',
  'ditado desligado': 'dictation disabled',
  'o ditado só funciona pelo próprio computador (http://localhost)':
    'dictation only works from the computer running Crew (http://localhost)',
  'ditado desconhecido': 'unknown dictation',
  'entregas desligadas (precisam do terminal: acesso local)': 'deliveries disabled (they need the terminal: local access)',
  'as entregas só abrem pelo próprio computador (http://localhost)':
    'deliveries only open from the computer running Crew (http://localhost)',
  'anexo desconhecido: atualize a lista de entregas': 'unknown attachment: refresh the deliveries list',
  'arquivos desligados': 'files disabled',
  'só o auxiliar do próprio computador': 'only the helper on the computer running Crew',
  'esperado {id, name}': 'expected {id, name}',

  // server/http/remote.ts

  // server/main.ts
  '   Novo agente: desligado ({0}).': '   New agent: off ({0}).',
  'ligue com CREW_PTY=1': 'turn it on with CREW_PTY=1',
  'mesma trava das mensagens': 'same lock as messages',
  '   Novo agente: ligado, pelo auxiliar do host (deixe npm run codex:bridge rodando no computador).':
    '   New agent: on, via the host helper (keep npm run codex:bridge running on the computer).',
  '   Novo agente: ligado ({0} --bg; pasta ainda não confiável abre no app do Claude).':
    '   New agent: on ({0} --bg; a folder not yet trusted opens in the Claude app).',
  '   Novo agente: ligado, só pelo app do Claude (claude não encontrado no PATH).':
    '   New agent: on, only via the Claude app (claude not found in PATH).',

  // server/remote/tls.ts

  // server/spawn/attachments.ts
  'arquivo vazio': 'empty file',
  'arquivo ilegível (base64)': 'unreadable file (base64)',
  'o arquivo passa de {0} MB': 'the file exceeds {0} MB',
  'anexos demais esperando: envie o pedido ou tente de novo daqui a pouco':
    'too many attachments waiting: send the request or try again shortly',
  'anexos inválidos': 'invalid attachments',
  'no máximo {0} anexos por pedido': 'at most {0} attachments per request',
  'um anexo expirou: anexe de novo': 'an attachment expired: attach it again',
  'Anexo enviado pelo Crew (leia antes de começar):': 'Attachment sent via Crew (read it before starting):',
  'Anexos enviados pelo Crew (leia antes de começar):': 'Attachments sent via Crew (read them before starting):',

  // server/spawn/spawn.ts
  'escolha uma pasta (caminho absoluto, ex.: /Users/voce/projeto)': 'choose a folder (absolute path, e.g. /Users/you/project)',
  'o pedido passa de {0} caracteres': 'the request exceeds {0} characters',
  'o claude não começou a sessão': "claude didn't start the session",
  'a pasta ainda não é confiável para o Claude Code: rode `claude` nela uma vez no computador e aceite o aviso':
    "the folder isn't trusted by Claude Code yet: run `claude` in it once on the computer and accept the warning",
  'falhou ao abrir o app': "couldn't open the app",
  '{0}; e o app não abriu ({1})': "{0}; and the app didn't open ({1})",
  'não é uma pasta': 'not a folder',
  'pasta não encontrada neste computador': 'folder not found on this computer',
  'o auxiliar do computador não está rodando: deixe npm run codex:bridge no ar (o Crew está no Docker)':
    "the computer's helper isn't running: keep npm run codex:bridge running (Crew is in Docker)",
  'já há {0} agentes novos esperando para abrir': 'there are already {0} new agents waiting to open',
  'o auxiliar não abriu o app': "the helper didn't open the app",
  'não deu para gravar os anexos ({0})': "couldn't save the attachments ({0})",
  'o auxiliar do computador não buscou o pedido': "the computer's helper didn't fetch the request",
  'o auxiliar do computador não confirmou': "the computer's helper didn't confirm",

  // scripts/codex-bridge.ts

  // scripts/docker-up.ts

  // scripts/hooks-install.ts

  // scripts/remote-mdns.ts

  // scripts/remote-setup.ts

  // client/src/ui/settings.ts

  // client/src/ui/permission.ts
  '✓ Aprovar nesta sessão': '✓ Approve for this session',

  // server/main.ts
  '   Aprovação do codex no terminal pelo escritório: desligada ({0}).': '   Codex approval in the terminal from the office: off ({0}).',
  '   Aprovação do codex no terminal pelo escritório: pelo daemon do app-server, quando o codex o deixar no ar ({0}).':
    '   Codex approval in the terminal from the office: through the app-server daemon, whenever codex keeps it running ({0}).',

  // server/sources/codex/appserver/service.ts
  'Codex ({0}): a conexão com o app-server caiu ({1}); os pedidos voltam ao hook até reconectar.':
    'Codex ({0}): the connection to the app-server dropped ({1}); requests go back to the hook until it reconnects.',
  'Codex ({0}): o app-server não ficou pronto ({1}); os pedidos seguem com o hook e tento de novo.':
    "Codex ({0}): the app-server wasn't ready ({1}); requests keep going through the hook and I'll try again.",
  'o daemon não responde': "the daemon isn't responding",
  'o daemon não responde ({0})': "the daemon isn't responding ({0})",

  // client/src/art/character/appearance.ts
  'Não combina com este cabelo': "Doesn't go with this hair",
  'Não combina com o boné ou o gorro': "Doesn't go with the cap or beanie",
  'Não combina com o laço': "Doesn't go with the bow",

  // shared/world/intro.ts

  // server/config.ts, server/main.ts, server/http/app.ts and server/world/ (Crew World)
  // client/src/ui/world/world-popups.ts
  'Agora não': 'Not now',
};
