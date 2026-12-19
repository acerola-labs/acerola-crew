import type { IconDef } from '../icon-def.type';

/** Basic status icons: alert, question, sleep, check, heart, coffee, music, idea, sweat, star, lightning, chat and box. */
export const BASIC_ICONS = {
  alert: {
    rows: ['....o....', '...oyo...', '...yky...', '..yykyy..', '..yykyy..', '.yyykyyy.', '.yyyyyyy.', 'yyyykyyyy', 'ddddddddd'],
    pal: { o: '#fff2a8', y: '#f7c843', k: '#4a3510', d: '#d9a12a' },
  },
  question: {
    rows: ['..bbbbb..', '.bbwwwbb.', 'bbwbbbwbb', 'bbbbbbwbb', 'bbbbbwbbb', 'bbbbwbbbb', 'bbbbbbbbb', '.bbbwbbb.', '..ddddd..'],
    pal: { b: '#4f8fe6', w: '#ffffff', d: '#3466b8' },
  },
  zzz: {
    rows: ['.....zzzz', '.......z.', '......z..', 'zzz..zzzz', '..z......', '.z.......', 'zzz......'],
    pal: { z: '#cfe3ff' },
  },
  check: {
    rows: ['..ggggg..', '.ggggggg.', 'gggggggwg', 'ggggggwwg', 'gwggggwgg', 'gwwggwwgg', 'ggwwwwggg', '.ggwwggg.', '..ddddd..'],
    pal: { g: '#45b866', w: '#ffffff', d: '#2f8a4a' },
  },
  heart: {
    rows: ['.rr...rr.', 'rhrr.rrrr', 'rhrrrrrrr', 'rrrrrrrrr', '.rrrrrrd.', '..rrrrd..', '...rrd...', '....d....'],
    pal: { r: '#ef5a6f', h: '#ffb3bf', d: '#c23a50' },
  },
  coffee: {
    rows: ['..s..s...', '.s..s....', '..s..s...', 'wwwwwww..', 'wccccchhh', 'wrrrrrw.h', 'wrrrrrwhh', 'wwwwwww..', '.ddddd...'],
    pal: { s: '#e6ecf5', w: '#f4f2ee', c: '#6b4226', r: '#e2604f', h: '#d6d2c8', d: '#b9b3a6' },
  },
  music: {
    rows: ['...nnnnnn', '...nhhhhn', '...n....n', '...n....n', '...n....n', '.nnn..nnn', 'nnnn.nnnn', '.nn...nn.'],
    pal: { n: '#8d66cf', h: '#b89aea' },
  },
  idea: {
    rows: ['..yyyyy..', '.yhhyyyy.', 'yhhyyyyyy', 'yhyyyyyyy', 'yyyyyyyyd', '.yyyyyyd.', '..yyyyd..', '..ggggg..', '...ggg...'],
    pal: { y: '#ffd84d', h: '#fff4b8', d: '#e0b12e', g: '#9aa2ae' },
  },
  sweat: {
    rows: ['...b...', '...b...', '..bbb..', '.bwbbb.', '.bwbbb.', 'bbbbbbb', '.bbbbd.', '..ddd..'],
    pal: { b: '#6fc3f2', w: '#e6f6ff', d: '#3f9ad6' },
  },
  star: {
    rows: ['....y....', '...yhy...', '...yhy...', 'yyyyhyyyy', '.yyyyyyy.', '..yyyyy..', '..yyyyy..', '.yyd.dyy.', '.yd...dy.'],
    pal: { y: '#ffcf3f', h: '#fff2a8', d: '#d99e1f' },
  },
  lightning: {
    rows: ['....yyy', '...yyy.', '..yyy..', '.yyyyyy', '...yyy.', '..yyy..', '.yyd...', '.yd....', 'yd.....'],
    pal: { y: '#ffd84d', d: '#e0a62e' },
  },
  chat: {
    rows: ['.wwwwwwww.', 'wwwwwwwwww', 'wwkwwkwwkw', 'wwwwwwwwww', '.wwwwwwww.', '..ww......', '.w........'],
    pal: { w: '#ffffff', k: '#5b6b85' },
  },
  box: {
    rows: ['.hhhtthhh.', 'hhhhtthhhh', 'ccccttcccc', 'cccctttccd', 'ccccccccdd', 'cccllllccd', 'ccccccccdd', '.ddddddddd'],
    pal: { h: '#e2b47a', c: '#c99a5e', t: '#f1dfb6', l: '#8b6a43', d: '#a87b45' },
  },
} satisfies Record<string, IconDef>;
