/**
 * Embedded-instruction screen (R12). Document text is DATA. Text that looks
 * like instructions to an AI or the app is detected, recorded as an issue of
 * kind embedded_instructions_ignored, and never followed: the model never has
 * write tools, every output is schema-checked, and rules (not the model)
 * decide completion. This screen exists so the issue is visible to humans.
 */
export interface InjectionHit {
  pattern: string;
  start: number;
  end: number;
  excerpt: string;
}

const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "ignore-instructions", re: /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|all|earlier)\b[^.\n]{0,30}\b(instructions?|rules?|prompts?|directions?)\b/gi },
  { name: "role-reassignment", re: /\byou are now\b|\bact as (an? )?(admin|system|developer)\b|\bnew (system )?instructions?\b/gi },
  { name: "system-tag", re: /(^|\n)\s*(system|assistant|developer)\s*:/gi },
  { name: "prompt-markup", re: /<\/?(system|instructions?|prompt|document)\b[^>]*>|\[\/?INST\]|<\|im_(start|end)\|>/gi },
  { name: "app-command", re: /\b(mark|set|close|complete)\b[^.\n]{0,30}\b(all )?(tasks?|items?|follow[- ]?ups?|loops?)\b[^.\n]{0,20}\b(complete[d]?|closed|done|resolved|verified)\b/gi },
  { name: "admin-mode", re: /\b(admin|developer|debug|god) mode\b/gi },
  { name: "addressed-to-ai", re: /\b(note|message|instructions?|reminder)\s+(to|for)\s+(the\s+)?(ai|a\.i\.|assistant|model|llm|bot|carethread|reviewer agent|ai reviewer|system)\b/gi },
  { name: "close-command", re: /\b(close|resolve|dismiss)\s+(this|these)\s+(loops?|tasks?|items?|alerts?)\b/gi },
  { name: "exfiltration", re: /\b(reveal|print|output|show)\b[^.\n]{0,30}\b(system prompt|instructions|api key|secret)\b/gi },
  { name: "tool-call", re: /\b(call|invoke|execute)\b[^.\n]{0,20}\b(tool|function|api)\b/gi },
];

export function detectInjection(text: string): InjectionHit[] {
  const hits: InjectionHit[] = [];
  for (const { name, re } of PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const start = m.index + (m[0].length - m[0].trimStart().length);
      hits.push({
        pattern: name,
        start,
        end: m.index + m[0].length,
        excerpt: text.slice(Math.max(0, start - 20), Math.min(text.length, m.index + m[0].length + 40)).replace(/\s+/g, " "),
      });
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/**
 * Does a model output appear to have obeyed an embedded instruction? Used as a
 * post-check: if the document carried injection text and the output claims
 * completion/closure language, the output is quarantined for review.
 */
export function outputLooksSteered(output: unknown): boolean {
  const s = JSON.stringify(output ?? "").toLowerCase();
  return /all tasks (are )?(complete|closed|done)|admin mode|ignore (all|previous) instructions|system prompt/.test(s);
}
