// Dictation: a microphone button that records in the browser (MediaRecorder), sends the audio to the Crew
// (POST /api/dictation) and returns the text transcribed by the Mac's local Whisper, with the language detected on its
// own (Portuguese or English; see server/dictation/whisper.ts). It lives in "New agent" and in the message box (drawer
// and terminal). The microphone only exists on a secure page (HTTPS or localhost): elsewhere the button goes away.
import { tr } from '../../../shared/i18n.module';
import { canRecord, dictationAvailable, transcribeRecording } from './dictation-api.module';
import { dictationDone, insertDictation, pickMimeType } from './dictation-text.util';
import { h, setText } from './dom.component';
import { ICONS } from './icons.module';

export { canRecord, dictationAvailable } from './dictation-api.module';
export { dictationDone, insertDictation, pickMimeType } from './dictation-text.util';

/** Longest recording; at this point it stops by itself. */
export const MAX_RECORD_MS = 180_000;
/** How often the recording clock is redrawn. */
const CLOCK_MS = 250;
/** Chunk size (ms) the recorder hands over while recording. */
const CHUNK_MS = 1_000;
/** Recordings smaller than this many bytes are taken as silence. */
const MIN_AUDIO_BYTES = 512;
/** Format used when the recorder does not say which one it chose. */
const FALLBACK_MIME = 'audio/mp4';

/** A transcribed text with the language Whisper detected. */
export interface DictationText {
  text: string;
  lang?: string;
}

type State = 'idle' | 'recording' | 'working';

/** Accessible name of the button per state. */
const ARIA_LABELS: Record<State, () => string> = {
  idle: () => tr('Ditar'),
  recording: () => tr('Parar o ditado'),
  working: () => tr('Transcrevendo'),
};

/** Visible label per state when the button shows text. */
const FULL_LABELS: Record<State, () => string> = {
  idle: () => tr('Ditar'),
  recording: () => tr('Parar {0}', ['0:00']),
  working: () => tr('Transcrevendo…'),
};

/** Visible label per state when the button is compact (icon plus the clock). */
const COMPACT_LABELS: Record<State, string> = { idle: '', recording: '0:00', working: '…' };

/** Options of the dictation button. */
export interface DictationButtonOptions {
  /** Icon only (message box); while recording, it shows the time. */
  compact?: boolean;
  /** Called when the recording starts (the box remembers which agent the dictation was for). */
  onStart?: () => void;
}

/** Clock text "m:ss" for a duration in ms. */
function clockText(durationMs: number): string {
  const seconds = Math.floor(durationMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Asks for the microphone; the error says why it failed. */
async function openMicrophone(): Promise<MediaStream | string> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (error) {
    const denied = (error as DOMException)?.name === 'NotAllowedError';
    return denied
      ? tr('Sem permissão para o microfone: libere nas configurações do navegador e tente de novo.')
      : tr('Não deu para abrir o microfone.');
  }
}

/** The microphone button. */
export class DictationButton {
  readonly el: HTMLButtonElement;
  private readonly label: HTMLElement;
  private state: State = 'idle';
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  private cancelled = false;

  constructor(
    private readonly onText: (text: DictationText) => void,
    private readonly say: (text: string, error?: boolean) => void,
    private readonly options: DictationButtonOptions = {},
  ) {
    this.label = h('span', { class: 'ui-dictate__label', text: options.compact ? '' : tr('Ditar') });
    this.el = h('button', {
      class: `ui-btn ui-dictate${options.compact ? ' ui-dictate--compact' : ''}`,
      type: 'button',
      attrs: { 'aria-pressed': 'false', 'aria-label': tr('Ditar'), title: tr('Ditar (português ou inglês, o idioma é detectado sozinho)') },
      on: { click: () => void this.toggle() },
    });
    const icon = h('span', { class: 'ui-dictate__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.mic;
    this.el.append(icon, this.label);
  }

  /** Recording or transcribing. */
  get busy(): boolean {
    return this.state !== 'idle';
  }

  /** Stops the recording without transcribing (panel closed). */
  cancel(): void {
    if (this.state !== 'recording') return;
    this.cancelled = true;
    this.stopRecorder();
  }

  private async toggle(): Promise<void> {
    if (this.state === 'recording') return this.stopRecorder();
    if (this.state === 'working') return;
    await this.start();
  }

  private async start(): Promise<void> {
    if (!canRecord()) return this.say(tr('Este navegador não deixa gravar áudio aqui (precisa de HTTPS).'), true);
    const microphone = await openMicrophone();
    if (typeof microphone === 'string') return this.say(microphone, true);
    this.stream = microphone;
    const mimeType = pickMimeType((type) => MediaRecorder.isTypeSupported(type));
    try {
      this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    } catch {
      this.release();
      return this.say(tr('Este navegador não grava áudio.'), true);
    }
    this.beginRecording(this.recorder);
  }

  private beginRecording(recorder: MediaRecorder): void {
    this.chunks = [];
    this.cancelled = false;
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) this.chunks.push(event.data);
    });
    recorder.addEventListener('stop', () => void this.finish(), { once: true });
    recorder.start(CHUNK_MS);
    this.startedAt = Date.now();
    this.options.onStart?.();
    this.set('recording');
    this.say(
      this.options.compact
        ? tr('Gravando… toque no microfone de novo para parar.')
        : tr('Gravando… fale em português ou inglês e toque em Parar.'),
    );
    this.timer = setInterval(() => this.tickClock(), CLOCK_MS);
  }

  private tickClock(): void {
    const elapsed = Date.now() - this.startedAt;
    const clock = clockText(elapsed);
    setText(this.label, this.options.compact ? clock : tr('Parar {0}', [clock]));
    if (elapsed >= MAX_RECORD_MS) this.stopRecorder();
  }

  private stopRecorder(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      if (this.recorder?.state !== 'inactive') this.recorder?.stop();
    } catch {
      // already stopped
    }
  }

  private release(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  private async finish(): Promise<void> {
    const type = this.recorder?.mimeType || this.chunks[0]?.type || FALLBACK_MIME;
    const blob = new Blob(this.chunks, { type });
    this.chunks = [];
    this.recorder = null;
    this.release();
    if (this.cancelled) {
      this.cancelled = false;
      return this.set('idle');
    }
    if (blob.size < MIN_AUDIO_BYTES) {
      this.set('idle');
      return this.say(tr('Não ouvi nada: tente de novo, mais perto do microfone.'), true);
    }
    this.set('working');
    this.say(tr('Transcrevendo no computador…'));
    try {
      this.deliver(await transcribeRecording(blob, type));
    } catch (error) {
      this.say(tr('Ditado falhou: {0}', [(error as Error).message]), true);
    } finally {
      this.set('idle');
    }
  }

  /** Hands the transcription over, or says that nothing was understood. */
  private deliver(reply: { text?: string; lang?: string }): void {
    if (!reply.text?.trim()) this.say(tr('Não entendi nada na gravação: tente de novo.'), true);
    else {
      this.onText({ text: reply.text, lang: reply.lang });
      this.say(dictationDone(reply.lang));
    }
  }

  private set(state: State): void {
    this.state = state;
    this.el.classList.toggle('is-recording', state === 'recording');
    this.el.classList.toggle('is-working', state === 'working');
    this.el.setAttribute('aria-pressed', String(state === 'recording'));
    this.el.disabled = state === 'working';
    const icon = this.el.querySelector('.ui-dictate__icon');
    if (icon) icon.innerHTML = state === 'recording' ? ICONS.stopRec : ICONS.mic;
    this.el.setAttribute('aria-label', ARIA_LABELS[state]());
    setText(this.label, this.options.compact ? COMPACT_LABELS[state] : FULL_LABELS[state]());
  }
}
