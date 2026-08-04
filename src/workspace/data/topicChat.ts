import type { ClaudeTurn } from './claudeClient';
import type { ChatMessage, Topic } from '../schema';

/**
 * Prompt assembly for Topic Chat (Phase 2A §16). Pure and separately testable
 * from the network call — the system prompt injects Project AI Instructions
 * (§6) whenever the project has them enabled, and Topic instructions always,
 * so a Topic Chat turn is grounded the same way regardless of which UI (this
 * one, or a future Rule/Nominal Data chat) triggers it.
 */

export function buildTopicChatSystemPrompt(
  topic: Topic,
  project: { aiInstructions: string; aiInstructionsEnabled: boolean },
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
  return parts.join('\n\n');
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
