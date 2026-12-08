// Checks for the images the user uploads (the brand logo, the icon of an engine). Uploads arrive as JSON with the PNG in
// base64: the server guard accepts writes only with Content-Type JSON (see http/guard.ts), the same as the spawn attachments.
import { tr } from '../../shared/i18n.module';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Largest side accepted: a PNG is cheap to send and expensive to decode, so an absurd size is refused up front. */
export const MAX_SIDE = 4096;

/** Size of the JSON body for a file of `maxBytes`: base64 grows by 4/3, plus a little for the JSON around it. */
export const uploadBodyLimit = (maxBytes: number): number => Math.ceil((maxBytes * 4) / 3) + 1024;

/** A validated PNG upload: the decoded bytes and the dimensions read from its IHDR chunk. */
export interface PngUpload {
  png: Buffer;
  width: number;
  height: number;
}

/** A PNG from a request body {data: base64}, or the message that says what is wrong. */
export function parsePngUpload(body: unknown, maxBytes: number): PngUpload | { error: string } {
  const data = (body as { data?: unknown } | null)?.data;
  if (typeof data !== 'string' || !data) return { error: tr('esperado {data} com a imagem PNG em base64') };
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return { error: tr('imagem ilegível (base64)') };
  const png = Buffer.from(data, 'base64');
  if (png.length > maxBytes) return { error: tr('imagem grande demais (máximo {0} KB)', [Math.floor(maxBytes / 1024)]) };
  // Signature, then the IHDR chunk (length, type, width, height).
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE) || png.toString('latin1', 12, 16) !== 'IHDR')
    return { error: tr('só PNG é aceito') };
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE)
    return { error: tr('imagem com tamanho inválido (até {0} px de lado)', [MAX_SIDE]) };
  return { png, width, height };
}
