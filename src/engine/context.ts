/**
 * Context corpus assembly for LLM grounding. Sources are labeled blocks
 * (`--- Source: floor-schedule.csv ---`) with a hard character budget:
 * ~50k chars (≈12k tokens) with a visible truncation marker — never silent.
 */

export const CONTEXT_CHAR_BUDGET = 50_000;

export type ContextSource = { label: string; text: string };

export type CombinedContext = {
  text: string;
  /** Character count of the combined corpus (before any truncation). */
  totalChars: number;
  truncated: boolean;
};

const TRUNCATION_MARK = '\n…[truncated — context budget reached]';

export function approxTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

export function combineContext(
  sources: readonly ContextSource[],
  budget: number = CONTEXT_CHAR_BUDGET,
): CombinedContext {
  const blocks = sources.map(
    (s) => `--- Source: ${s.label.trim() || 'unnamed'} ---\n${s.text}`,
  );
  const totalChars = blocks.reduce((sum, b) => sum + b.length, 0) + Math.max(0, blocks.length - 1) * 2;

  const parts: string[] = [];
  let used = 0;
  let truncated = false;
  for (const block of blocks) {
    const separator = parts.length > 0 ? 2 : 0; // '\n\n'
    if (used + separator + block.length <= budget) {
      parts.push(block);
      used += separator + block.length;
      continue;
    }
    const room = budget - used - separator - TRUNCATION_MARK.length;
    if (room > 0) {
      parts.push(block.slice(0, room) + TRUNCATION_MARK);
    }
    truncated = true;
    break; // budget exhausted — later sources are dropped (visibly flagged)
  }
  return { text: parts.join('\n\n'), totalChars, truncated };
}
