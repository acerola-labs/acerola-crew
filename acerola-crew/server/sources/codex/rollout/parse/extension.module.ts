// Extension items (camelCase): web.search (search in the code mode), clock.sleep (id = call_id of the function_call: it falls
// into the same activity) and image_gen.*. Any other type generates nothing.
import type { ActivityDescription } from '../../../../../shared/activity/activity.module';
import { tr } from '../../../../../shared/i18n.module';
import { maskedCut } from '../mask.module';
import { sleepDesc, webDesc } from '../tools.util';
import { num, str, type Rec } from '../util.util';
import type { LineEmitter } from './emitter.module';

/** What an extension item shows: the activity and the tool name it is filed under. */
interface Described {
  desc: ActivityDescription;
  tool: string;
}

/** Longest revised prompt kept as the image activity's detail. */
const IMAGE_PROMPT_MAX = 300;

/** The image generation activity, with the revised prompt as detail. */
function imageDesc(item: Rec): Described {
  const prompt = str(item.revisedPrompt);
  const desc: ActivityDescription = { kind: 'other', icon: '🎨', text: tr('Gerando imagem') };
  if (prompt) desc.detail = maskedCut(prompt, IMAGE_PROMPT_MAX);
  return { desc, tool: 'image_gen' };
}

/** The describer of each extension kind, by exact name. */
const EXACT_KINDS: Record<string, (item: Rec) => Described> = {
  'web.search': (item) => webDesc(item.action, str(item.query)),
  'clock.sleep': () => ({ desc: sleepDesc(), tool: 'clock.sleep' }),
};

/** The description of an extension item, or undefined for a kind that generates nothing. */
function describeExtension(kind: string, item: Rec): Described | undefined {
  if (Object.hasOwn(EXACT_KINDS, kind)) return EXACT_KINDS[kind](item);
  return kind.startsWith('image_gen') ? imageDesc(item) : undefined;
}

/**
 * Extension item. In legacy, the function_call already counted the tool (the clock.sleep Extension is also written there); it
 * does not call sawPaginated, for the same reason.
 */
export function extension(emitter: LineEmitter, item: Rec, id: string | undefined): void {
  const kind = str(item.kind) ?? '';
  const described = describeExtension(kind, item);
  if (!described) return;
  if (emitter.state.mode !== 'legacy') emitter.countTool();
  emitter.done(id);
  emitter.push(described.desc, {
    key: id,
    tool: described.tool,
    callId: id,
    durationMs: kind === 'clock.sleep' ? num(item.durationMs) : undefined,
  });
}
