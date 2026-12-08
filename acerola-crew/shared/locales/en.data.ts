// English translation. Key = original PT text (exactly as passed to tr()); value = English. The entries live in the en-*.data.ts
// parts (one per region, merged in order: a later part wins on a repeated key).
// The {0}, {1}... gaps (and the named ones, like {sala}) must appear in the translation, in any order.
// A missing key = the text stays in PT. `npm run i18n:check` lists the untranslated texts and the leftover keys.
import { EN_CLIENT_1 } from './en-client-1.data';
import { EN_CLIENT_2 } from './en-client-2.data';
import { EN_CLIENT_3 } from './en-client-3.data';
import { EN_CLIENT_4 } from './en-client-4.data';
import { EN_CLIENT_5 } from './en-client-5.data';
import { EN_CLIENT_6 } from './en-client-6.data';
import { EN_SHARED_1 } from './en-shared-1.data';
import { EN_SHARED_2 } from './en-shared-2.data';
import { EN_SHARED_3 } from './en-shared-3.data';
import { EN_SERVER_1 } from './en-server-1.data';
import { EN_SERVER_2 } from './en-server-2.data';
import { EN_SERVER_3 } from './en-server-3.data';
import { EN_EXTRA_1 } from './en-extra-1.data';
import { EN_EXTRA_2 } from './en-extra-2.data';
import { EN_EXTRA_3 } from './en-extra-3.data';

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
  ...EN_SERVER_1,
  ...EN_SERVER_2,
  ...EN_SERVER_3,
  ...EN_EXTRA_1,
  ...EN_EXTRA_2,
  ...EN_EXTRA_3,
};
