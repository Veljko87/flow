import { describe, expect, it } from 'vitest';
import {
  buildKnowledgeContextBlock,
  buildTopicChatSystemPrompt,
  buildTopicChatTurns,
  KNOWLEDGE_CONTEXT_CHAR_LIMIT,
  parseTableResponse,
} from './topicChat';
import type { ChatMessage, Topic } from '../schema';

function topic(over: Partial<Topic> = {}): Topic {
  return {
    id: 'topic-1',
    projectId: 'p1',
    documentIds: ['doc-1'],
    name: 'Опис локације',
    instructions: '',
    localKnowledgeSourceIds: [],
    messageIds: [],
    order: 0,
    shared: false,
    ...over,
  };
}

describe('buildTopicChatSystemPrompt', () => {
  it('includes topic instructions when set', () => {
    const prompt = buildTopicChatSystemPrompt(topic({ instructions: 'Пиши на српском.' }), {
      aiInstructions: '',
      aiInstructionsEnabled: false,
    });
    expect(prompt).toContain('Пиши на српском.');
    expect(prompt).toContain('Опис локације');
  });

  it('injects project AI instructions only when enabled', () => {
    const disabled = buildTopicChatSystemPrompt(topic(), {
      aiInstructions: 'Use metric units only.',
      aiInstructionsEnabled: false,
    });
    expect(disabled).not.toContain('Use metric units only.');

    const enabled = buildTopicChatSystemPrompt(topic(), {
      aiInstructions: 'Use metric units only.',
      aiInstructionsEnabled: true,
    });
    expect(enabled).toContain('Use metric units only.');
  });

  it('omits blank instruction sections rather than emitting empty headers', () => {
    const prompt = buildTopicChatSystemPrompt(topic({ instructions: '' }), {
      aiInstructions: '   ',
      aiInstructionsEnabled: true,
    });
    expect(prompt).not.toContain('Project instructions:');
    expect(prompt).not.toContain('Topic instructions');
  });

  it('adds the table instruction only when asked for table output', () => {
    const asText = buildTopicChatSystemPrompt(topic(), { aiInstructions: '', aiInstructionsEnabled: false }, 'text');
    const asTable = buildTopicChatSystemPrompt(topic(), { aiInstructions: '', aiInstructionsEnabled: false }, 'table');
    expect(asText).not.toContain('```json');
    expect(asTable).toContain('```json');
  });

  it('includes Global Knowledge context only when non-blank', () => {
    const withContext = buildTopicChatSystemPrompt(
      topic(),
      { aiInstructions: '', aiInstructionsEnabled: false },
      'text',
      '--- Source: gazette.pdf ---\nMax height 12m.',
    );
    expect(withContext).toContain('Global Knowledge');
    expect(withContext).toContain('Max height 12m.');

    const withoutContext = buildTopicChatSystemPrompt(topic(), { aiInstructions: '', aiInstructionsEnabled: false }, 'text', '   ');
    expect(withoutContext).not.toContain('Global Knowledge');
  });
});

describe('parseTableResponse', () => {
  it('parses a fenced ```json block into rows', () => {
    const text = 'Here you go:\n```json\n[["Материјал", "Количина"], ["Бетон", "12"]]\n```\n';
    expect(parseTableResponse(text)).toEqual({
      rows: [
        ['Материјал', 'Количина'],
        ['Бетон', '12'],
      ],
    });
  });

  it('falls back to a bare fenced block with no language tag', () => {
    const text = '```\n[["a", "b"]]\n```';
    expect(parseTableResponse(text)).toEqual({ rows: [['a', 'b']] });
  });

  it('accepts raw JSON with no fence at all', () => {
    expect(parseTableResponse('[["x"]]')).toEqual({ rows: [['x']] });
  });

  it('coerces non-string cells (numbers, booleans) to strings rather than rejecting the row', () => {
    expect(parseTableResponse('[["n", "b"], [1, true]]')).toEqual({ rows: [['n', 'b'], ['1', 'true']] });
  });

  it('returns null (never throws) for prose, malformed JSON, or a non-rectangular shape', () => {
    expect(parseTableResponse('Sorry, I cannot do that.')).toBeNull();
    expect(parseTableResponse('```json\n{not valid\n```')).toBeNull();
    expect(parseTableResponse('[["a"], "not a row"]')).toBeNull();
    expect(parseTableResponse('')).toBeNull();
  });
});

describe('buildTopicChatTurns', () => {
  const msg = (over: Partial<ChatMessage>): ChatMessage => ({
    id: 'm1',
    scopeType: 'topic',
    scopeId: 'topic-1',
    role: 'user',
    contentType: 'text',
    content: 'hi',
    createdAt: '2026-01-01T00:00:00Z',
    ...over,
  });

  it('replays prior text turns in order, then appends the new prompt', () => {
    const history = [msg({ role: 'user', content: 'first' }), msg({ id: 'm2', role: 'assistant', content: 'reply' })];
    const turns = buildTopicChatTurns(history, 'second');
    expect(turns).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'reply' },
      { role: 'user', content: 'second' },
    ]);
  });

  it('skips non-text messages (tables, proposals, errors) and a system role', () => {
    const history = [
      msg({ contentType: 'table', content: { rows: [] } }),
      msg({ id: 'm2', contentType: 'proposal', content: 'x' }),
      msg({ id: 'm3', role: 'system', content: 'ignored' }),
      msg({ id: 'm4', role: 'assistant', content: 'kept' }),
    ];
    expect(buildTopicChatTurns(history, 'next')).toEqual([
      { role: 'assistant', content: 'kept' },
      { role: 'user', content: 'next' },
    ]);
  });

  it('skips a blank text message rather than sending an empty turn', () => {
    const history = [msg({ content: '   ' })];
    expect(buildTopicChatTurns(history, 'next')).toEqual([{ role: 'user', content: 'next' }]);
  });
});

describe('buildKnowledgeContextBlock', () => {
  it('labels each source, Context-Combiner style', () => {
    const block = buildKnowledgeContextBlock([
      { name: 'gazette.pdf', content: 'Max height 12m.' },
      { name: 'site notes', content: 'South-facing lot.' },
    ]);
    expect(block).toBe('--- Source: gazette.pdf ---\nMax height 12m.\n\n--- Source: site notes ---\nSouth-facing lot.');
  });

  it('skips sources with no content — not ready yet, not "disabled" (§21)', () => {
    const block = buildKnowledgeContextBlock([
      { name: 'loading.pdf', content: undefined },
      { name: 'blank', content: '   ' },
      { name: 'real', content: 'text' },
    ]);
    expect(block).toBe('--- Source: real ---\ntext');
  });

  it('returns empty when nothing has content, rather than an empty section', () => {
    expect(buildKnowledgeContextBlock([])).toBe('');
    expect(buildKnowledgeContextBlock([{ name: 'x', content: undefined }])).toBe('');
  });

  it('truncates past the shared ~50k budget with a visible warning', () => {
    const block = buildKnowledgeContextBlock([{ name: 'huge', content: 'x'.repeat(KNOWLEDGE_CONTEXT_CHAR_LIMIT + 100) }]);
    expect(block).toContain('[Truncated');
    expect(block.length).toBeLessThan(KNOWLEDGE_CONTEXT_CHAR_LIMIT + 200);
  });
});
