// Types of the appearance drawn from a seed (pure: no Node and no DOM), shared by the office and the Crew World.
import type { ACCESSORIES, BOTTOM_STYLES, FACIAL_HAIR, HAIR_STYLES, TOP_STYLES } from './appearance.module';

/** One of the hair styles the draw can pick. */
export type HairStyle = (typeof HAIR_STYLES)[number];
/** One of the top (upper clothing) styles the draw can pick. */
export type TopStyle = (typeof TOP_STYLES)[number];
/** One of the accessories the draw can pick. */
export type Accessory = (typeof ACCESSORIES)[number];
/** One of the facial hair styles the draw can pick. */
export type FacialHair = (typeof FACIAL_HAIR)[number];
/** One of the bottom (lower clothing) styles the draw can pick. */
export type BottomStyle = (typeof BOTTOM_STYLES)[number];

/** The visual hint of a character: it only biases the styles drawn. */
export type Look = 'f' | 'm';

/** Full appearance (same format as `Appearance` in client/src/art/api.type.ts; the client checks they never drift apart). */
export interface SeedAppearance {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  eyes: string;
  top: string;
  topAccent: string;
  topStyle: TopStyle;
  bottom: string;
  shoes: string;
  accessory: Accessory;
  accessoryColor: string;
  /** Badge/lanyard around the neck (subagents). null = no badge. */
  lanyard: string | null;
  look: Look;
  facialHair?: FacialHair;
  bottomStyle?: BottomStyle;
}
