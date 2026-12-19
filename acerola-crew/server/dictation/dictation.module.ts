// Dictation by the office (microphone in "New agent"): the browser records, sends the audio in POST /api/dictation (JSON
// base64: the guard requires JSON on every POST) and polls GET /api/dictation/:id until the text arrives. The local
// Whisper does the transcription (dictation/whisper.ts):
// - Node mode: the server itself, if it found whisper-cli, ffmpeg and a model;
// - Docker: the host helper (scripts/codex-bridge.ts) fetches from POST /api/host/dictation/poll and returns the text in
//   POST /api/host/dictation/ack. It only fetches when it has Whisper, so "available" = helper seen recently.
// The audio stays only in memory and disappears as soon as it is delivered; the text, until it is read (or 5 min).
import { randomUUID } from 'node:crypto';
import { tr } from '../../shared/i18n.module';
import { HostWait, pollWithWait } from '../host-wait.component';
import type { Transcriber } from './whisper.module';

/** Audio of up to about 3 min (phones record AAC/Opus, far less than that per minute). */
export const AUDIO_MAX_BYTES = 12 * 1024 * 1024;
/** Largest accepted POST /api/dictation body: the base64 of the audio limit plus JSON overhead. */
export const AUDIO_BODY_MAX = Math.ceil((AUDIO_MAX_BYTES * 4) / 3) + 16 * 1024;
/** How long after the helper's last contact it still counts as present. */
export const HOST_PRESENCE_MS = 10_000;
const QUEUED_TIMEOUT_MS = 30_000;
const SENT_TIMEOUT_MS = 150_000;
const KEEP_MS = 5 * 60_000;
const MAX_OPEN = 4;
const TEXT_MAX = 20_000;
const ERROR_MAX = 300;

/** Lifecycle state of a dictation: queued, sent for transcription, done, or failed. */
export type DictationStatus = 'queued' | 'sent' | 'done' | 'failed';

/** Public view of a dictation request: its id, status, and the text or error once known. */
export interface DictationInfo {
  id: string;
  status: DictationStatus;
  text?: string;
  lang?: string;
  error?: string;
}

interface Entry {
  info: DictationInfo;
  audio: Buffer | null;
  type: string;
  at: number;
}

/** Options for DictationService: an optional in-process transcriber, plus clock and id generators (injectable for tests). */
export interface DictationServiceOptions {
  /** Node mode with Whisper: transcribes here. Absent: queue for the host helper. */
  transcriber?: Transcriber;
  now?: () => number;
  newId?: () => string;
}

/** Result of submitting audio: the queued dictation, or the reason it was refused. */
export type DictationSubmit = { dictation: DictationInfo } | { error: 'invalid' | 'unavailable' | 'too-many'; reason: string };

const AUDIO_TYPE_PATTERN = /^audio\/[\w.+-]+(;\s*codecs=[\w.,"' -]+)?$/i;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

/** True when the value is a non-empty base64 string. */
const isBase64 = (value: unknown): value is string => typeof value === 'string' && !!value && BASE64_PATTERN.test(value);

/** Checks the body of POST /api/dictation: {type, data (base64)}. */
export function parseAudio(raw: unknown): { type: string; data: Buffer } | { error: string } {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const type = typeof body.type === 'string' && AUDIO_TYPE_PATTERN.test(body.type) ? body.type : '';
  if (!type) return { error: tr('formato de áudio desconhecido') };
  if (!isBase64(body.data)) return { error: tr('áudio ilegível') };
  const data = Buffer.from(body.data, 'base64');
  if (data.length < 64) return { error: tr('gravação curta demais') };
  if (data.length > AUDIO_MAX_BYTES) return { error: tr('gravação longa demais (até uns 3 minutos)') };
  return { type, data };
}

/** The value when it is a string, otherwise an empty string. */
const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The `results` array of a helper acknowledgement, or an empty list when the body has none. */
function ackResults(raw: unknown): unknown[] {
  if (!raw || typeof raw !== 'object') return [];
  const results = (raw as { results?: unknown }).results;
  return Array.isArray(results) ? results : [];
}

/** Holds dictation requests in memory and transcribes them, either here or through the host helper. */
export class DictationService {
  private readonly entries = new Map<string, Entry>();
  private readonly host: HostWait;
  private readonly now: () => number;

  constructor(private readonly opts: DictationServiceOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.host = new HostWait(HOST_PRESENCE_MS, this.now);
  }

  available(): boolean {
    return !!this.opts.transcriber || this.host.present();
  }

  submit(raw: unknown): DictationSubmit {
    this.prune();
    const audio = parseAudio(raw);
    if ('error' in audio) return { error: 'invalid', reason: audio.error };
    if (!this.available()) {
      return {
        error: 'unavailable',
        reason: tr('ditado indisponível: o Whisper não está instalado no computador ou o auxiliar (npm run codex:bridge) parou'),
      };
    }
    let open = 0;
    for (const item of this.entries.values()) if (item.info.status === 'queued' || item.info.status === 'sent') open++;
    if (open >= MAX_OPEN) return { error: 'too-many', reason: tr('ditados demais esperando: aguarde o anterior') };
    const info: DictationInfo = { id: this.opts.newId?.() ?? randomUUID(), status: 'queued' };
    const entry: Entry = { info, audio: audio.data, type: audio.type, at: this.now() };
    this.entries.set(info.id, entry);
    if (this.opts.transcriber) void this.transcribeHere(entry, this.opts.transcriber);
    else this.host.wake();
    return { dictation: { ...info } };
  }

  get(id: string): DictationInfo | undefined {
    this.prune();
    const entry = this.entries.get(id);
    return entry && { ...entry.info };
  }

  /** Helper round: marks presence and hands over the queued audio (base64), which leaves memory here. */
  poll(): Array<{ id: string; type: string; data: string }> {
    this.host.seen();
    this.prune();
    const out: Array<{ id: string; type: string; data: string }> = [];
    for (const entry of this.entries.values()) {
      if (entry.info.status !== 'queued' || !entry.audio) continue;
      entry.info.status = 'sent';
      entry.at = this.now();
      out.push({ id: entry.info.id, type: entry.type, data: entry.audio.toString('base64') });
      entry.audio = null;
    }
    return out;
  }

  /** Round with waiting (?wait=1): with no audio in the queue, it stays put until one arrives or `delayMs` passes. */
  pollWait(delayMs: number, signal?: AbortSignal): Promise<Array<{ id: string; type: string; data: string }>> {
    return pollWithWait(this.host, () => this.poll(), delayMs, signal);
  }

  ack(raw: unknown): void {
    this.host.seen();
    for (const result of ackResults(raw)) this.applyAckResult(result);
  }

  /** Applies one helper result to the dictation it names, if that one is still waiting for it. */
  private applyAckResult(result: unknown): void {
    const x = result && typeof result === 'object' ? (result as Record<string, unknown>) : {};
    const entry = typeof x.id === 'string' ? this.entries.get(x.id) : undefined;
    if (!entry || entry.info.status !== 'sent') return;
    if (x.ok === true && typeof x.text === 'string') this.finish(entry, { text: x.text, lang: asString(x.lang) });
    else this.fail(entry, asString(x.error) || tr('o auxiliar não transcreveu'));
  }

  private async transcribeHere(entry: Entry, transcribe: Transcriber): Promise<void> {
    const audio = entry.audio;
    entry.audio = null;
    entry.info.status = 'sent';
    if (!audio) return this.fail(entry, tr('áudio perdido'));
    try {
      this.finish(entry, await transcribe(audio, entry.type));
    } catch (err) {
      this.fail(entry, (err as Error).message || tr('o Whisper falhou'));
    }
  }

  private finish(entry: Entry, result: { text: string; lang: string }): void {
    entry.info.status = 'done';
    entry.info.text = result.text.slice(0, TEXT_MAX);
    entry.info.lang = /^[a-z]{2,3}$/.test(result.lang) ? result.lang : undefined;
    entry.at = this.now();
  }

  private fail(entry: Entry, error: string): void {
    entry.audio = null;
    entry.info.status = 'failed';
    entry.info.error = error.slice(0, ERROR_MAX);
    entry.at = this.now();
  }

  private prune(): void {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      const age = now - entry.at;
      if (entry.info.status === 'queued' && age > QUEUED_TIMEOUT_MS) this.fail(entry, tr('o auxiliar do computador não buscou o áudio'));
      else if (entry.info.status === 'sent' && age > SENT_TIMEOUT_MS) this.fail(entry, tr('a transcrição demorou demais'));
      else if ((entry.info.status === 'done' || entry.info.status === 'failed') && age > KEEP_MS) this.entries.delete(id);
    }
  }
}
