// Tests of the text of a delivery: the markdown stripping, the cut, and the files a reply cites.
import { normalize } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cut, headlineOf, linkedFiles, stripMarkdown, summaryOf } from './text.util';

describe('stripMarkdown', () => {
  it('removes code blocks, links, emphasis, headings and list marks', () => {
    const text = '# Title\n\nSome **bold** and `code` with [a link](http://x.y) and\n\n- item';
    expect(stripMarkdown(text)).toBe('Title Some bold and code with a link and item');
  });
});

describe('cut', () => {
  it('keeps short text as it is', () => {
    expect(cut('short', 10)).toBe('short');
  });

  it('cuts at a word boundary with an ellipsis', () => {
    expect(cut('alpha beta gamma delta', 14)).toBe('alpha beta…');
  });
});

describe('headlineOf and summaryOf', () => {
  it('takes the first sentence as the headline', () => {
    expect(headlineOf('Done the work. More details follow.')).toBe('Done the work.');
  });

  it('gives no summary for a single paragraph', () => {
    expect(summaryOf('Only one paragraph here.', 'Only one paragraph here.')).toBeUndefined();
  });
});

describe('linkedFiles', () => {
  it('keeps absolute image paths and ignores URLs', () => {
    const text = 'See [shot](/tmp/shot.png) and [site](https://example.com/a.png).';
    expect(linkedFiles(text)).toEqual([normalize('/tmp/shot.png')]);
  });

  it('ignores relative paths when there is no project folder', () => {
    expect(linkedFiles('See [shot](docs/shot.png).')).toEqual([]);
  });
});
