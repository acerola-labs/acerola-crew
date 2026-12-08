/** Last segment of a path ("/p/shop" -> "shop"), or the whole path when it has no segment. */
export function pathBasename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}
