import { describe, expect, it } from 'vitest';
import { isDownloadAndRun, shellSegments } from './explain-shell.module';

describe('shellSegments', () => {
  it('peels sudo and wrappers and notes the redirect', () => {
    const [seg] = shellSegments('sudo -u me nohup env A=1 npm run build >> out.log');
    expect(seg).toMatchObject({ prog: 'npm', sudo: true, redirect: 'out.log', append: true, words: ['npm', 'run', 'build'] });
  });

  it('drops stderr redirects and descriptor copies are kept as words', () => {
    const [seg] = shellSegments('make 2> err.txt');
    expect(seg).toMatchObject({ prog: 'make', words: ['make'] });
    expect(seg.redirect).toBeUndefined();
    expect(shellSegments('make 2>&1')[0].words).toEqual(['make', '2>&1']);
  });

  it('skips setup segments and comments', () => {
    expect(shellSegments('# note\ncd x && export A=1; npm test').map((seg) => seg.prog)).toEqual(['npm']);
  });

  it('turns a bare redirect into an echo that writes the file', () => {
    expect(shellSegments('> file.txt')[0]).toMatchObject({ prog: 'echo', redirect: 'file.txt' });
  });

  it('follows bash -c and keeps the sudo of the outer call', () => {
    const segs = shellSegments('sudo bash -c "rm a; ls"');
    expect(segs.map((seg) => [seg.prog, seg.sudo])).toEqual([
      ['rm', true],
      ['ls', true],
    ]);
  });

  it('remembers which segment piped into which, and recognizes download-and-run', () => {
    const [download, shell] = shellSegments('curl https://x.io/i | sh');
    expect(shell.pipedFrom).toBe(download);
    expect(isDownloadAndRun(shell)).toBe(true);
    expect(isDownloadAndRun(download)).toBe(false);
    expect(shellSegments('curl https://x.io/i || sh')[1].pipedFrom).toBeUndefined();
  });
});
