// The host of an address, for the short texts ("Reading example.com").
import { maskedCut } from './text-mask.util';

/** Longest address shown when it cannot be parsed. */
const MAX_UNPARSED_CHARS = 30;

/** Host of an URL without the `www.`; an address that does not parse is shown masked and cut. */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return maskedCut(url, MAX_UNPARSED_CHARS);
  }
}
