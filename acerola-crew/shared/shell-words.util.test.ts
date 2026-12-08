import { describe, expect, it } from 'vitest';
import { shellWords, splitShell } from './shell-words.util';

describe('shellWords', () => {
  it('splits on blanks and keeps quoted text whole', () => {
    expect(shellWords(`git commit -m "a b" 'c d'`)).toEqual(['git', 'commit', '-m', 'a b', 'c d']);
  });

  it('keeps an empty quoted word', () => {
    expect(shellWords(`sed -i '' x`)).toEqual(['sed', '-i', '', 'x']);
  });

  it('unescapes backslashes outside quotes and the escapable ones inside double quotes', () => {
    expect(shellWords('a\\ b "c\\"d" "e\\nf"')).toEqual(['a b', 'c"d', 'e\\nf']);
  });

  it('keeps substitutions whole inside the word', () => {
    expect(shellWords('NOW=$(date +%s) echo `uname -a` x')).toEqual(['NOW=$(date +%s)', 'echo', '`uname -a`', 'x']);
  });

  it('keeps nested parentheses of a substitution together', () => {
    expect(shellWords('a=$(b (c d) e) f')).toEqual(['a=$(b (c d) e)', 'f']);
  });

  it('ends with a lone trailing backslash as a plain character', () => {
    expect(shellWords('a\\')).toEqual(['a\\']);
  });
});

describe('splitShell', () => {
  it('splits at the top-level operators', () => {
    expect(splitShell('a | b && c || d; e & f')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('does not split inside quotes or subshells', () => {
    expect(splitShell(`echo "a | b" 'c; d' && (x | y) ; \`p && q\``)).toEqual([`echo "a | b" 'c; d'`, '(x | y)', '`p && q`']);
  });

  it('does not treat redirects with an ampersand as a background operator', () => {
    expect(splitShell('cmd 2>&1 | tail')).toEqual(['cmd 2>&1', 'tail']);
    expect(splitShell('cmd &> out; next')).toEqual(['cmd &> out', 'next']);
  });

  it('skips an escaped character', () => {
    expect(splitShell('a \\| b')).toEqual(['a \\| b']);
  });
});
