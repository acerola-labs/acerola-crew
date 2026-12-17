import type { IconDef } from '../icon-def.type';

/** Social-life icons: coin, sparkle, trophy and the three rock-paper-scissors hands. */
export const SOCIAL_ICONS = {
  coin: {
    // Golden coin seen from the front: light rim at the top left, shadow at the bottom right, a "C"
    // engraved in the middle and a shine.
    rows: ['..yyyy..', '.yhwyyy.', 'yhyKKyyd', 'yhKyyyyd', 'yhKyyyyd', 'yyyKKyyd', '.yyyyydd', '..dddd..'],
    pal: { y: '#ffcf3f', h: '#fff2a8', w: '#ffffff', K: '#d4931c', d: '#c98a1c' },
  },
  sparkle: {
    // 4-point sparkle: white center and long, thin arms.
    rows: ['....y....', '....y....', '...yhy...', '..yhwhy..', 'yyhwwwhyy', '..yhwhy..', '...yhy...', '....y....', '....y....'],
    pal: { y: '#ffe07a', h: '#fff6c8', w: '#ffffff' },
  },
  trophy: {
    // Golden cup with handles and a wooden pedestal.
    rows: ['yhhhyyyyd', 'yhwhyyydy', 'y.hhyyd.y', '.yhhyyd.y', '..hyyyd..', '...yyd...', '....y....', '..bbbbb..', '.BBBBBBB.'],
    pal: { y: '#ffcf3f', h: '#fff2a8', w: '#ffffff', d: '#d99e1f', b: '#a8723f', B: '#7a4f2a' },
  },
  hand_rock: {
    // Closed fist seen from the front: three knuckles on top, creases between the fingers and the thumb
    // across the bottom (warmer tone).
    rows: ['.LL.LL.LL.', 'LsskssksSS', 'LsskssksSS', 'LssssssssS', 'LTTTTTsssS', '.TTTTTssS.', '..SSSSSS..'],
    pal: { L: '#ffe0c4', s: '#f6c9a2', S: '#d99d72', k: '#c48660', T: '#ecb68b' },
  },
  hand_paper: {
    // Open hand: four stretched, separated fingers, thumb open to the side.
    rows: ['..L.L....', '.LsLsL...', '.LsLsLs..', '.LsLsLs..', 'LLsssss..', 'sLssssss.', '.sssssSS.', '..ssssS..', '..SSSS...'],
    pal: { L: '#ffe0c4', s: '#f6c9a2', S: '#d99d72' },
  },
  hand_scissors: {
    // Index and middle fingers open in a V; the other fingers folded into the fist.
    rows: ['.L...L...', '.Ls..Ls..', '..Ls.Ls..', '..LsLs...', '.LLsssk..', '.LsksksS.', '.sssssSS.', '..SSSSS..'],
    pal: { L: '#ffe0c4', s: '#f6c9a2', S: '#d99d72', k: '#c48660' },
  },
} satisfies Record<string, IconDef>;
