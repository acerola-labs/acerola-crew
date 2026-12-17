// Dictation: turns the audio recorded in the browser into text with the LOCAL Whisper (whisper.cpp: `whisper-cli`), without
// sending the voice to any service. The language is detected by itself (`-l auto`); as dictation is in Portuguese or
// English, a result in another language (Whisper sometimes confuses Portuguese with Spanish or Galician) is redone in
// Portuguese. It needs whisper-cli, ffmpeg (phone audio comes as mp4/webm) and a multilingual ggml-*.bin model (the ".en"
// ones only understand English and are left out). It runs where Whisper is: the server in Node mode, the host helper
// (scripts/codex-bridge.ts) in Docker. No shell (execFile), with a deadline, in a temporary folder deleted at the end.
// Plain Node with no dependencies: it is also imported by the host helper (via tsx).
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { tr } from '../../shared/i18n.module';

/** How long each whisper-cli or ffmpeg run may take before it is killed. */
export const TRANSCRIBE_TIMEOUT_MS = 120_000;
/** Dictation languages: the first is the fallback when the detected one is not in the list. */
export const DEFAULT_LANGS = ['pt', 'en'] as const;
/** From the best to the lightest: uses the first one that exists. */
const MODELS = ['ggml-large-v3-turbo.bin', 'ggml-large-v3.bin', 'ggml-medium.bin', 'ggml-small.bin', 'ggml-base.bin', 'ggml-tiny.bin'];

/** The paths of the tools and the model the transcriber needs, and the languages to accept. */
export interface WhisperSetup {
  bin: string;
  ffmpeg: string;
  model: string;
  langs: string[];
}

/** What the transcriber returns: the recognized text and its language code. */
export interface Transcript {
  text: string;
  /** ISO code of the recognized language (e.g. "pt", "en"). */
  lang: string;
}

/** Turns recorded audio (and its MIME type) into a transcript. */
export type Transcriber = (audio: Buffer, type: string) => Promise<Transcript>;

function onPath(name: string, env: NodeJS.ProcessEnv): string | undefined {
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

/** An executable named by an env variable, else one of the usual install paths, else one on the PATH. */
function findTool(
  tool: { name: string; override: string | undefined; usual: string[] },
  env: NodeJS.ProcessEnv,
  exists: (p: string) => boolean,
) {
  return tool.override?.trim() || tool.usual.find(exists) || onPath(tool.name, env);
}

/** The best multilingual model: the env override, else the first existing one from the best to the lightest. */
function findModel(env: NodeJS.ProcessEnv, exists: (p: string) => boolean): string | undefined {
  const home = env.HOME || homedir();
  const dirs = [
    join(home, '.local', 'share', 'whisper'),
    join(home, '.whisper'),
    '/opt/homebrew/share/whisper-cpp',
    '/usr/local/share/whisper-cpp',
  ];
  return env.CREW_WHISPER_MODEL?.trim() || MODELS.flatMap((modelName) => dirs.map((dirPath) => join(dirPath, modelName))).find(exists);
}

/** The dictation languages from CREW_DICTATION_LANGS, or the defaults when none is valid. */
function dictationLangs(env: NodeJS.ProcessEnv): string[] {
  const langs = (env.CREW_DICTATION_LANGS ?? '')
    .split(',')
    .map((lang) => lang.trim().toLowerCase())
    .filter((lang) => /^[a-z]{2,3}$/.test(lang));
  return langs.length ? langs : [...DEFAULT_LANGS];
}

/** Finds whisper-cli, ffmpeg and the best multilingual model; undefined (with the reason) if any is missing. */
export function findWhisper(
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = existsSync,
): WhisperSetup | { missing: string } {
  const bin = findTool(
    { name: 'whisper-cli', override: env.CREW_WHISPER_BIN, usual: ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'] },
    env,
    exists,
  );
  if (!bin || !exists(bin)) return { missing: 'whisper-cli (brew install whisper-cpp)' };
  const ffmpeg = findTool(
    { name: 'ffmpeg', override: env.CREW_FFMPEG_BIN, usual: ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'] },
    env,
    exists,
  );
  if (!ffmpeg || !exists(ffmpeg)) return { missing: 'ffmpeg (brew install ffmpeg)' };
  const model = findModel(env, exists);
  if (!model || !exists(model))
    return { missing: tr('um modelo multilíngue do Whisper (ggml-small.bin ou ggml-base.bin em ~/.local/share/whisper)') };
  return { bin, ffmpeg, model, langs: dictationLangs(env) };
}

function run(bin: string, args: string[], timeoutMs: number): Promise<{ ok: true } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }, (err, _out, stderr) => {
      if (!err) return resolve({ ok: true });
      const line =
        (stderr || err.message || '')
          .split('\n')
          .filter((text) => text.trim())
          .pop() ?? tr('falhou');
      resolve({ ok: false, error: line.trim().slice(0, 300) });
    });
  });
}

/** Text and language from the whisper-cli JSON (-oj). */
export function parseWhisperJson(raw: string): Transcript {
  const json = JSON.parse(raw) as { result?: { language?: unknown }; transcription?: Array<{ text?: unknown }> };
  const text = (json.transcription ?? [])
    .map((segment) => (typeof segment.text === 'string' ? segment.text : ''))
    .join(' ')
    .replace(/\[(BLANK_AUDIO|MUSIC|Música|SILENCE)\]|\((?:silence|música|music)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { text, lang: typeof json.result?.language === 'string' ? json.result.language : '' };
}

/** Transcriber with whisper-cli; the temporary folder is removed at the end, with or without an error. */
export function createWhisperTranscriber(setup: WhisperSetup, timeoutMs = TRANSCRIBE_TIMEOUT_MS): Transcriber {
  return async (audio) => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-dictation-'));
    try {
      const input = join(dir, 'audio.in');
      const wav = join(dir, 'audio.wav');
      writeFileSync(input, audio, { mode: 0o600 });
      const conv = await run(
        setup.ffmpeg,
        ['-nostdin', '-loglevel', 'error', '-y', '-i', input, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav],
        timeoutMs,
      );
      if (!conv.ok) throw new Error(tr('não deu para ler o áudio ({0})', [conv.error]));
      const pass = async (lang: string): Promise<Transcript> => {
        const out = join(dir, `out-${lang}`);
        const result = await run(setup.bin, ['-m', setup.model, '-l', lang, '-f', wav, '-nt', '-np', '-oj', '-of', out], timeoutMs);
        if (!result.ok) throw new Error(tr('o Whisper falhou ({0})', [result.error]));
        return parseWhisperJson(readFileSync(`${out}.json`, 'utf8'));
      };
      const first = await pass('auto');
      if (!first.lang || setup.langs.includes(first.lang) || !first.text) return first;
      // Detected a language outside the list (e.g. "es" for Portuguese): redoes it in the main language.
      const again = await pass(setup.langs[0]);
      return { text: again.text, lang: setup.langs[0] };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
