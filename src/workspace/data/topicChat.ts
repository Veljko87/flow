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
  if (outputFormat === 'table') parts.push(TABLE_INSTRUCTION);
  return parts.join('\n\n');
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
