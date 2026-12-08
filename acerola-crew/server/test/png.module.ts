// Test helper: PNG bytes. `PNG_1X1` is a real, valid 1x1 image; `fakePng` builds just the signature and the header with any
// size (enough for the checks the server makes, which do not decode the image).
/** A real, valid 1x1 PNG image, as bytes. */
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** PNG bytes with a valid signature and IHDR header of the given size, plus `extra` zero bytes. */
export function fakePng(width: number, height: number, extra = 0): Buffer {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'latin1');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.alloc(extra)]);
}

/** The body of an upload request: {data: base64}. */
export const uploadBody = (png: Buffer): { data: string } => ({ data: png.toString('base64') });
