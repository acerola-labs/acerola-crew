// Guessing whether a short text is written in Portuguese or in English (the agents usually write descriptions in English).

const PORTUGUESE_WORDS = /\b(de|da|do|das|dos|para|pra|com|em|no|na|nos|nas|um|uma|os|as|que|por|sem|ao|aos|pelo|pela|e|o)\b/gi;
const PORTUGUESE_ACCENTS = /[ãõçáéíóúâêôà]/gi;
const PORTUGUESE_GERUNDS = /\b\w+(?:ando|endo|indo)\b/gi;
const ENGLISH_WORDS =
  /\b(the|of|to|for|with|and|in|on|from|an|by|into|all|its|is|are|run|check|start|stop|show|list|get|read|count|find|kill|build|test|verify|wait|open|print|fetch|install|update|create|remove|screenshot)\b/gi;

/** How many times the pattern matches in the text. */
function countMatches(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

/** Descriptions in Portuguese sometimes come ready in the Bash `description`; in English they are no use as text. */
export function looksPortuguese(text: string): boolean {
  const portuguese =
    countMatches(text, PORTUGUESE_WORDS) + countMatches(text, PORTUGUESE_GERUNDS) + countMatches(text, PORTUGUESE_ACCENTS) * 2;
  return portuguese > countMatches(text, ENGLISH_WORDS);
}

/** A lighter variant of looksPortuguese that ignores the gerund endings. */
export function looksPortugueseLite(text: string): boolean {
  const portuguese = countMatches(text, PORTUGUESE_WORDS) + countMatches(text, PORTUGUESE_ACCENTS) * 2;
  return portuguese > countMatches(text, ENGLISH_WORDS);
}
