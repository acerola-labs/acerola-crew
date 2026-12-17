// One-time move of the custom brand from files to the object store: <folder>/brand/logo.png and signage.png (where earlier
// versions looked for them) become objects in the bucket, and the file is renamed to <name>.imported as a backup. It runs at
// every boot and only does something while a file is still there. A name the store already has is left alone (the file
// stays where it is); a file that is not a valid PNG is reported and left where it is.
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { errMsg, log } from '../log.module';
import { BRAND_MAX_BYTES, BRAND_NAMES, type BrandStore } from './brand.module';
import { parsePngUpload } from './images.module';

/** Moves one brand file to the object store; true when it was moved. A failure is logged and the file stays. */
async function importBrandFile(file: string, name: (typeof BRAND_NAMES)[number], brand: BrandStore): Promise<boolean> {
  try {
    if (brand.get(name)) {
      log.warn(`the object store already has the brand '${name}'; ${file} stays where it is.`);
      return false;
    }
    const upload = parsePngUpload({ data: readFileSync(file).toString('base64') }, BRAND_MAX_BYTES);
    if ('error' in upload) throw new Error(upload.error);
    await brand.set(name, upload.png);
    renameSync(file, `${file}.imported`);
    return true;
  } catch (err) {
    log.warn(`could not move ${file} to the object store (${errMsg(err)}); it stays where it is.`);
    return false;
  }
}

/** Returns how many brand images were moved. */
export async function importBrandFiles(dirs: readonly string[], brand: BrandStore): Promise<number> {
  let moved = 0;
  for (const dir of new Set(dirs)) {
    for (const name of BRAND_NAMES) {
      const file = join(dir, 'brand', `${name}.png`);
      if (!existsSync(file)) continue;
      if (await importBrandFile(file, name, brand)) moved++;
    }
  }
  if (moved) log.info(`moved ${moved} brand image(s) to the object store.`);
  return moved;
}
