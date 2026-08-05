import type { ClaudeTurn } from './claudeClient';
import type { ChatMessage, Topic } from '../schema';

/**
 * Prompt assembly for Topic Chat (Phase 2A §16). Pure and separately testable
 * from the network call — the system prompt injects Project AI Instructions
 * (§6) whenever the project has them enabled, and Topic instructions always,
 * so a Topic Chat turn is grounded the same way regardless of which UI (this
 * one, or a future Rule/Nominal Data chat) triggers it.
 */

export type TopicChatOutputFormat = 'text' | 'table';

const TABLE_INSTRUCTION =
  'Respond with ONLY a single fenced ```json code block containing a JSON array of arrays of ' +
  'strings — the first row is the header row, every other row is data. No prose before or after ' +
  'the code block, no markdown table syntax, no explanation.';

export function buildTopicChatSystemPrompt(
  topic: Topic,
  project: { aiInstructions: string; aiInstructionsEnabled: boolean },
  outputFormat: TopicChatOutputFormat = 'text',
  knowledgeContext = '',
): string {
  const parts = [
    'You are FluxDoc Topic Chat, an assistant embedded in a professional technical-document ' +
      'authoring workspace. You help research, draft, rewrite, extract, structure, calculate, and ' +
      'summarize content for the active Topic. Write in a register suitable for direct insertion ' +
      'into a formal technical document unless asked otherwise.',
  ];
  if (project.aiInstructionsEnabled && project.aiInstructions.trim() !== '') {
    parts.push(`Project instructions:\n${project.aiInstructions.trim()}`);
  }
  if (topic.instructions.trim() !== '') {
    parts.push(`Topic instructions for "${topic.name}":\n${topic.instructions.trim()}`);
  }
  if (knowledgeContext.trim() !== '') {
    parts.push(`Global Knowledge (grounding material — cite it, don't just repeat it verbatim):\n${knowledgeContext.trim()}`);
  }
  if (outputFormat === 'table') parts.push(TABLE_INSTRUCTION);
  return parts.join('\n\n');
}

/** Brief §4 (Context Combiner) caps combined context at ~50k chars; Global Knowledge reuses the same budget. */
export const KNOWLEDGE_CONTEXT_CHAR_LIMIT = 50_000;

export type KnowledgeContextSource = { name: string; content?: string };

/**
 * Merges enabled Global Knowledge sources into one labeled corpus, the same
 * `--- Source: name ---` convention the Phase 1 Context Combiner used —
 * consistent formatting for anything that hands the model multiple sources
 * at once. Sources with no content (still loading, errored, or a type this
 * build doesn't resolve yet) are silently skipped rather than injecting an
 * empty section — §21: "never include disabled sources silently" is about
 * *disabled* sources specifically; an enabled-but-not-ready source isn't
 * disabled, it just has nothing to contribute yet.
 */
export function buildKnowledgeContextBlock(sources: readonly KnowledgeContextSource[]): string {
  const withContent = sources.filter((s) => s.content !== undefined && s.content.trim() !== '');
  if (withContent.length === 0) return '';
  const combined = withContent.map((s) => `--- Source: ${s.name} ---\n${s.content}`).join('\n\n');
  if (combined.length <= KNOWLEDGE_CONTEXT_CHAR_LIMIT) return combined;
  return `${combined.slice(0, KNOWLEDGE_CONTEXT_CHAR_LIMIT)}\n\n[Truncated — combined sources exceeded ${KNOWLEDGE_CONTEXT_CHAR_LIMIT.toLocaleString()} characters.]`;
}

export type TableMessageContent = { rows: string[][] };

/**
 * Parses a table-format response (brief §16: "Topic Chat must support
 * explicit structured table output" — "must remain a real editable table,
 * not an image or flattened text"). Accepts a fenced ```json block, a bare
 * fenced block, or raw JSON with no fence, in that order of preference, so a
 * minor formatting slip doesn't throw the response away. Returns `null`
 * (never throws) when nothing parses to a rectangular array of arrays —
 * the caller falls back to showing the raw text rather than failing silently.
 */
export function parseTableResponse(text: string): TableMessageContent | null {
  const fenced = /```json\s*([\s\S]*?)```/i.exec(text) ?? /```\s*([\s\S]*?)```/.exec(text);
  const candidate = (fenced ? fenced[1] : text).trim();
  if (candidate === '') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;

  const rows: string[][] = [];
  for (const row of parsed) {
    if (!Array.isArray(row)) return null;
    rows.push(row.map((cell) => String(cell)));
  }
  return { rows };
}

/** Only prior text turns count as conversation history; tables/proposals/errors are not replayed. */
export function buildTopicChatTurns(history: readonly ChatMessage[], nextPrompt: string): ClaudeTurn[] {
  const turns: ClaudeTurn[] = [];
  for (const message of history) {
    if (message.contentType !== 'text') continue;
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    if (typeof message.content !== 'string' || message.content.trim() === '') continue;
    turns.push({ role: message.role, content: message.content });
  }
  turns.push({ role: 'user', content: nextPrompt });
  return turns;
}
