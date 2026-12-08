// Identifier of the compiled client build (dist/client): the name of the main bundle, which changes on every
// `npm run build`. It goes in the snapshot so that pages opened before an update notice it and reload.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BUNDLE = /bundle\/(main-[\w-]+)\.js/;

/** Reads the build id from the compiled index.html (cached by its modification time). */
export function createBuildReader(rootDir: string): () => string | undefined {
  const file = join(rootDir, 'dist', 'client', 'index.html');
  let mtime = -1;
  let id: string | undefined;
  return () => {
    try {
      const modifiedAt = statSync(file).mtimeMs;
      if (modifiedAt !== mtime) {
        mtime = modifiedAt;
        id = BUNDLE.exec(readFileSync(file, 'utf8'))?.[1];
      }
    } catch {
      mtime = -1;
      id = undefined;
    }
    return id;
  };
}
