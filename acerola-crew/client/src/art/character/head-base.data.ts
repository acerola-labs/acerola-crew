import type { HeadView, Tpl } from './hair-template.type';
import { tpl } from './hair-template.util';

/** Skin-only head template for each view; hair templates are drawn over it. */
export const HEAD_BASE: Readonly<Record<HeadView, Tpl>> = {
  down: tpl(0, 4, [
    '...ssssssss...',
    '..ssssssssss..',
    '.sssssssssssS.',
    '.sssssssssssS.',
    '.sssssssssssS.',
    '.sssssssssssS.',
    'ssssessssessSs',
    'SsssEssssEssSS',
    '.ssbssssssbsS.',
    '..ssssmmsssS..',
    '...sssssssS...',
  ]),
  up: tpl(0, 4, [
    '...ssssssss...',
    '..ssssssssss..',
    '.sssssssssssS.',
    '.sssssssssssS.',
    '.sssssssssssS.',
    '.sssssssssssS.',
    'ssssssssssssSs',
    'SssssssssssSSS',
    '.sssssssssssS.',
    '..ssssssssSS..',
    '...sssssssS...',
  ]),
  side: tpl(0, 4, [
    '...ssssssss...',
    '..ssssssssss..',
    '.sssssssssssS.',
    '.sssssssssssS.',
    '.sssssssssssS.',
    '.sssssssssssS.',
    '.sseSssssrsSS.',
    'sssEsssssrsSS.',
    '.sssbsssssSS..',
    '.smssssssSS...',
    '..sssssssS....',
  ]),
};
