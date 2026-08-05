import { describe, expect, it } from 'vitest';
import {
  buildAgentOperationsSystemPrompt,
  buildAgentPlanSystemPrompt,
  buildTopicTranscript,
  parseAgentPlan,
} from './agent';

const project = { aiInstructions: '', aiInstructionsEnabled: false };
const doc = { id: 'doc-1', name: 'ИДР', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } };

describe('buildAgentPlanSystemPrompt', () => {
  it('states the scope in plain language', () => {
    const prompt = buildAgentPlanSystemPrompt(project, 'phase', [doc], [], '', '', []);
    expect(prompt).toContain('every document in the current phase');
  });

  it('always includes the Nominal Data snapshot, even when empty', () => {
    const withData = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], 'Град: Београд', '', []);
    expect(withData).toContain('Град: Београд');
    const empty = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], '', '', []);
    expect(empty).toContain('(none yet)');
  });

  it('includes numbered document blocks matching agentOps indices', () => {
    const prompt = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], '', '', []);
    expect(prompt).toContain('[0] Paragraph: Hello');
    expect(prompt).toContain('id: doc-1');
  });

  it('includes missing-value warnings only when present', () => {
    const withWarnings = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], '', '', ['Спратност is required and empty']);
    expect(withWarnings).toContain('Missing required data');
    const without = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], '', '', []);
    expect(without).not.toContain('Missing required data');
  });

  it('includes selected Topics with instructions and transcript', () => {
    const prompt = buildAgentPlanSystemPrompt(
      project,
      'active-document',
      [doc],
      [{ id: 't1', name: 'Схема', instructions: 'Be terse.', transcript: 'User: hi\nAssistant: hello' }],
      '',
      '',
      [],
    );
    expect(prompt).toContain('Topic "Схема"');
    expect(prompt).toContain('Be terse.');
    expect(prompt).toContain('User: hi');
  });

  it('adds Global Knowledge only when non-blank', () => {
    const withGK = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], '', 'Max height 12m.', []);
    expect(withGK).toContain('Global Knowledge');
    const withoutGK = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], '', '', []);
    expect(withoutGK).not.toContain('Global Knowledge');
  });

  it('never asks for operations in the plan stage', () => {
    const prompt = buildAgentPlanSystemPrompt(project, 'active-document', [doc], [], '', '', []);
    expect(prompt).not.toContain('insertBlock');
  });
});

describe('buildAgentOperationsSystemPrompt', () => {
  const plan = { summary: 'Fill missing fields.', steps: ['Insert a heading', 'Propose Спратност'] };

  it('carries the approved plan and lists the operation shapes', () => {
    const prompt = buildAgentOperationsSystemPrompt(project, 'active-document', [doc], [], '', '', [], plan);
    expect(prompt).toContain('Fill missing fields.');
    expect(prompt).toContain('1. Insert a heading');
    expect(prompt).toContain('insertBlock');
    expect(prompt).toContain('proposeDataUpdate');
  });
});

describe('parseAgentPlan', () => {
  it('parses a fenced plan', () => {
    const text = '```json\n{"summary":"Do the thing","steps":["Step one","Step two"]}\n```';
    expect(parseAgentPlan(text)).toEqual({ summary: 'Do the thing', steps: ['Step one', 'Step two'] });
  });

  it('accepts raw JSON with no fence', () => {
    expect(parseAgentPlan('{"summary":"x","steps":["a"]}')).toEqual({ summary: 'x', steps: ['a'] });
  });

  it('returns null for prose, malformed JSON, empty summary, or empty steps', () => {
    expect(parseAgentPlan('I will do it.')).toBeNull();
    expect(parseAgentPlan('```json\n{not valid\n```')).toBeNull();
    expect(parseAgentPlan('{"summary":"","steps":["a"]}')).toBeNull();
    expect(parseAgentPlan('{"summary":"x","steps":[]}')).toBeNull();
    expect(parseAgentPlan('{"summary":"x","steps":[""]}')).toBeNull();
  });
});

describe('buildTopicTranscript', () => {
  it('formats user/assistant text turns and skips non-text content', () => {
    const transcript = buildTopicTranscript([
      { role: 'user', contentType: 'text', content: 'Hi' },
      { role: 'assistant', contentType: 'text', content: 'Hello' },
      { role: 'assistant', contentType: 'table', content: { rows: [] } },
    ]);
    expect(transcript).toBe('User: Hi\nAssistant: Hello');
  });

  it('caps to the tail of the transcript within the char limit', () => {
    const long = buildTopicTranscript([{ role: 'user', contentType: 'text', content: 'x'.repeat(100) }], 10);
    expect(long.length).toBe(10);
  });
});
