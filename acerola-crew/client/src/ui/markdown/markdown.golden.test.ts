// Regression net of the markdown renderer: a large corpus (edge cases and HTML injection attempts) is tokenized and
// rendered with a fake DOM; the result must stay byte for byte the same. Re-record with UPDATE_GOLDEN=1 only on purpose.
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { installFakeDom, serialize, type FakeElement } from '../fake/part-dom.util';
import { expectGolden } from '../golden-file.util';
import { renderMarkdown, splitTableRow, tokenizeBlocks, tokenizeInline } from './markdown.component';

const HAND_WRITTEN = [
  '',
  '   ',
  'plain text',
  'two\nlines\n\nand a new paragraph',
  'crlf\r\nline\r\n\r\nnext',
  '# Title\n## Sub\n### Third\n#### Fourth\n##### Fifth\n###### Sixth\n####### Seven',
  '#NoSpace\n# \n#\n# closing ##\n   # indented',
  '```ts\nconst a = **b**;\n# not a title\n```\nafter',
  '```\nunclosed fence\nstill code',
  '~~~py\nprint("x")\n~~~',
  '````\n```\ninner\n```\n````',
  '   ```js\n   indented()\n   ```',
  '```<script>alert(1)</script>\n<b>x</b>\n```',
  '- a\n- b\n  - c\n    - d\n      - e\n        - f\n          - g',
  '* star\n+ plus\n- dash',
  '1. one\n2. two\n3) three\n- switch\n1. again',
  '- loose\n\n- items\n\n- here\n\nparagraph',
  '- item\n  continued line\n  another',
  '10. ten\n11. eleven',
  '1) a\n2) b',
  'para\n2. not a list start\n1. start',
  'text\n- list interrupts',
  '> quote\n> more\n>\n> end\nnot quote',
  '>no space\n>>nested',
  '---\n***\n___\n- - -\n* * *\n--',
  'a | b\n--- | ---\n1 | 2\n3 | 4',
  '| a | b |\n|:--|--:|\n| 1 | 2 |\n| 3 | 4 | 5 |\n| 6 |',
  '| a | b | c |\n|:-:|---|:--|\n| `x|y` | \| pipe | z |',
  '| no | separator |\n| a | b |',
  '| single |\n| row |',
  'a | b',
  '|---|---|\n| a | b |',
  '**bold** *em* _em_ __bold__ `code` ``co`de`` ***both***',
  '**unclosed *em* and `tick',
  '* not em * here\n_ not em _ either',
  'snake_case_word and __init__ and 2*3*4',
  '\*escaped\* \_x\_ \[no\] \\ \a',
  '[link](https://example.com) [mail](mailto:a@b.co) [rel](/path) [js](javascript:alert(1)) [data](data:text/html,<b>x</b>)',
  '[a](http://x.com "title") [b](  http://y.com  ) [c]() [](http://z.com) [d](http://a b.com)',
  '<https://auto.link> <mailto:me@x.org> <ftp://nope> <script>alert(1)</script>',
  'see https://example.com/a_(b)_c, and (https://x.org/p). Then http://a.b/c?d=e&f=g! https:// plain',
  'xhttp://no.link and Http://UP.CASE.com/Path.',
  '<img src=x onerror=alert(1)> <b>bold</b> &amp; &lt; "quotes" \'single\'',
  '[<img src=x onerror=alert(1)>](https://ok.com)',
  '[x](https://ok.com" onclick="alert(1))',
  '[x](https://ok.com"><script>alert(1)</script>)',
  '`<script>alert(1)</script>`',
  '| <script> | a"b |\n|---|---|\n| <img src=x> | & |',
  '> <script>alert(1)</script>',
  '- <iframe src=javascript:alert(1)>',
  '# <h1 onclick=x>',
  '```\n</pre><script>alert(1)</script>\n```',
  '[a](javascript:alert(1)) [b](JAVASCRIPT:alert(1)) [c](vbscript:x) [d](  javascript:x)',
  '[nested [brackets]](https://x.com) [a]b(https://x.com)',
  'ünïcödé 日本語 **negrito** `código` ÅÄÖ _ítálico_ 😀 **😀**',
  'line one  \nline two\\nline three',
  '    indented code\n\ttab code',
  '1. first\n   - nested\n2. second',
  '- a\n\n  para in item\n- b',
  '**a**b__c__d *e*f _g_h',
  '*a **b** c* **a *b* c**',
  '` `` ` and `` ` `` and ` a `',
  'end with backslash\\',
  'tab\tseparated | cells\n--- | ---\nx\ty | z',
];

const ATOMS = [
  'text',
  '**b**',
  '*i*',
  '_u_',
  '`c`',
  '[l](https://a.b)',
  'https://x.y/z',
  '\*',
  '<b>',
  '|',
  '- ',
  '1. ',
  '> ',
  '# ',
  '```',
  '\n',
  '\n\n',
  ' ',
  '**',
  '_',
  '*',
  '[',
  '](',
  ')',
  '"',
];

/** A deterministic pseudo-random sequence (no Math.random: the corpus must never change). */
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 0x100000000;
  };
}

function generated(count: number): string[] {
  const next = lcg(20260101);
  return Array.from({ length: count }, () =>
    Array.from({ length: 4 + Math.floor(next() * 14) }, () => ATOMS[Math.floor(next() * ATOMS.length)]).join(''),
  );
}

function transcript(source: string): string {
  const root = renderMarkdown(source) as unknown as FakeElement;
  return [
    `--- ${JSON.stringify(source)}`,
    `blocks ${JSON.stringify(tokenizeBlocks(source))}`,
    `inline ${JSON.stringify(tokenizeInline(source))}`,
    `row ${JSON.stringify(splitTableRow(source))}`,
    `html ${serialize(root)}`,
  ].join('\n');
}

describe('markdown: golden transcript', () => {
  beforeEach(() => {
    installFakeDom();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the tokens and the rendered HTML of the whole corpus', () => {
    const corpus = [...HAND_WRITTEN, ...generated(500)];
    expectGolden(import.meta.url, 'markdown', corpus.map(transcript).join('\n'));
  });
});
