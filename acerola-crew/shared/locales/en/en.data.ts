// English translation. Key = original PT text (exactly as passed to tr()); value = English. The entries live in the en-*.data.ts
// parts (one per region, merged in order: a later part wins on a repeated key).
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// A missing key = the text stays in PT. `npm run i18n:check` lists the untranslated texts and the leftover keys.
import { EN_CLIENT_1 } from './client/part-1.data';
import { EN_CLIENT_2 } from './client/part-2.data';
import { EN_CLIENT_3 } from './client/part-3.data';
import { EN_CLIENT_4 } from './client/part-4.data';
import { EN_CLIENT_5 } from './client/part-5.data';
import { EN_CLIENT_6 } from './client/part-6.data';
import { EN_SHARED_1 } from './shared/part-1.data';
import { EN_SHARED_2 } from './shared/part-2.data';
import { EN_SHARED_3 } from './shared/part-3.data';
import { EN_SHARED_4 } from './shared/part-4.data';
import { EN_SERVER_1 } from './server/part-1.data';
import { EN_SERVER_2 } from './server/part-2.data';
import { EN_SERVER_3 } from './server/part-3.data';
import { EN_SERVER_4 } from './server/part-4.data';
import { EN_EXTRA_1 } from './extra/part-1.data';
import { EN_EXTRA_2 } from './extra/part-2.data';
import { EN_EXTRA_3 } from './extra/part-3.data';
import { EN_EXTRA_4 } from './extra/part-4.data';

/** The English dictionary: every part merged, keyed by the original PT text. */
// quality-allow: exported name kept, it is imported by the i18n scripts, the tests and the server
export const EN: Readonly<Record<string, string>> = {
  ...EN_CLIENT_1,
  ...EN_CLIENT_2,
  ...EN_CLIENT_3,
  ...EN_CLIENT_4,
  ...EN_CLIENT_5,
  ...EN_CLIENT_6,
  ...EN_SHARED_1,
  ...EN_SHARED_2,
  ...EN_SHARED_3,
  ...EN_SHARED_4,
  ...EN_SERVER_1,
  ...EN_SERVER_2,
  ...EN_SERVER_3,
  ...EN_SERVER_4,
  ...EN_EXTRA_1,
  ...EN_EXTRA_2,
  ...EN_EXTRA_3,
  ...EN_EXTRA_4,
};
