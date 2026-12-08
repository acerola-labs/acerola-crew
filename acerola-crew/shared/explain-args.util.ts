// Reading the arguments of one command segment: positional words and flags.

/** Arguments without flags (everything after the program, stopping flag parsing at `--`). */
export function positional(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    if (word === '--') return [...out, ...words.slice(i + 1)];
    if (!(word.startsWith('-') && word.length > 1)) out.push(word);
  }
  return out;
}

/** Whether any of the flags is present, also inside a cluster of short flags (`-rf` has `-r`). */
export function hasFlag(words: string[], ...flags: string[]): boolean {
  return words
    .slice(1)
    .some(
      (word) =>
        flags.includes(word) || (/^-[a-zA-Z]+$/.test(word) && flags.some((flag) => /^-[a-zA-Z]$/.test(flag) && word.includes(flag[1]))),
    );
}

/** One value under each of the keys, as table entries. */
export function forKeys<T>(keys: readonly string[], value: T): Record<string, T> {
  return Object.fromEntries(keys.map((key) => [key, value]));
}
