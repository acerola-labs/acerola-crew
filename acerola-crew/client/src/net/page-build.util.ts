// Which build of the client this page is running, to notice when the server starts serving a newer one.

/**
 * Build of this page: the name of the main bundle (e.g. "main-BFqheOCa"), taken from the module's own URL.
 * In dev mode (source served by Vite) there is no bundle and the result is undefined.
 */
export function pageBuild(moduleUrl: string = import.meta.url): string | undefined {
  try {
    return /\/bundle\/(main-[\w-]+)\.js$/.exec(new URL(moduleUrl).pathname)?.[1];
  } catch {
    return undefined;
  }
}
