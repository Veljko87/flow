/**
 * Rule Chat store wiring (brief §14): per-field conversation (scopeId is the
 * field id, not a Topic), a proposal is tested against the real sandboxed
 * evaluator the moment it parses, and nothing is ever written to Nominal
 * Data until confirmRuleProposal (creates the Rule) and, separately,
 * applyRuleValue (writes the field) are explicitly called.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from './useWorkspaceStore';
import { createEmptyWorkspace } from './schema';

function activeProjectId(): string {
  return useWorkspaceStore.getState().activeProjectId;
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

let calls: { system?: string; messages: { role: string; content: string }[] }[] = [];

function stubClaude(replyLines: string[]) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const line of replyLines) controller.enqueue(new TextEncoder().encode(`${line}\n`));
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ done: true })}\n`));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }),
  );
}

beforeEach(() => {
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Тест'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const VALID_PROPOSAL = JSON.stringify({
  text: '```json\n{"explanation":"Doubles Бруто површина.","expression":"Бруто_површина * 2","usesFieldKeys":["Бруто површина"]}\n```',
});

function addFieldWithValue(key: string, valueType: 'text' | 'number' = 'text', value = '') {
  const fieldId = useWorkspaceStore.getState().addFieldDefinition({ key, sectionKey: 'project', valueType });
  if (value !== '') {
    useWorkspaceStore
      .getState()
      .setFieldValue(fieldId, { scopeType: 'project', scopeId: activeProjectId() }, valueType === 'number' ? { type: 'number', number: Number(value) } : { type: 'text', text: value });
  }
  return fieldId;
}

describe('sendRuleChatMessage', () => {
  it('is scoped to the field, not a Topic, and grounds the prompt in other fields as variables', async () => {
    stubClaude([VALID_PROPOSAL]);
    addFieldWithValue('Бруто површина', 'number', '120');
    const targetFieldId = addFieldWithValue('Нето површина');

    useWorkspaceStore.getState().sendRuleChatMessage(targetFieldId, 'double the gross area', 'claude-sonnet-5');
    await flushMicrotasks();

    const messages = Object.values(useWorkspaceStore.getState().messages);
    expect(messages).toHaveLength(2);
    for (const m of messages) {
      expect(m.scopeType).toBe('rule');
      expect(m.scopeId).toBe(targetFieldId);
    }
    expect(calls[0].system).toContain('Бруто површина → variable Бруто_површина = 120');
    expect(calls[0].system).toContain('"Нето површина"');
  });

  it('does nothing for a blank prompt or an unknown field', () => {
    stubClaude([]);
    useWorkspaceStore.getState().sendRuleChatMessage('no-such-field', 'do it', 'claude-sonnet-5');
    const fieldId = addFieldWithValue('x');
    useWorkspaceStore.getState().sendRuleChatMessage(fieldId, '   ', 'claude-sonnet-5');
    expect(Object.values(useWorkspaceStore.getState().messages)).toHaveLength(0);
    expect(calls).toEqual([]);
  });

  it('tests a parsed proposal immediately against the real sandboxed evaluator', async () => {
    stubClaude([VALID_PROPOSAL]);
    addFieldWithValue('Бруто површина', 'number', '120');
    const fieldId = addFieldWithValue('Нето површина');

    useWorkspaceStore.getState().sendRuleChatMessage(fieldId, 'double it', 'claude-sonnet-5');
    await flushMicrotasks();

    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;
    expect(assistant.contentType).toBe('proposal');
    expect(assistant.content).toEqual({
      explanation: 'Doubles Бруто површина.',
      expression: 'Бруто_површина * 2',
      usesFieldKeys: ['Бруто површина'],
      testResult: { ok: true, value: '240' },
    });
  });

  it('surfaces a failing test result rather than pretending the proposal is fine', async () => {
    stubClaude([JSON.stringify({ text: '```json\n{"explanation":"Broken.","expression":"undefinedVar + 1","usesFieldKeys":[]}\n```' })]);
    const fieldId = addFieldWithValue('x');
    useWorkspaceStore.getState().sendRuleChatMessage(fieldId, 'do something broken', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;
    const content = assistant.content as { testResult: { ok: boolean } };
    expect(content.testResult.ok).toBe(false);
  });

  it('falls back to a text message when the response does not parse as a proposal', async () => {
    stubClaude([JSON.stringify({ text: 'I need more information to propose a rule.' })]);
    const fieldId = addFieldWithValue('x');
    useWorkspaceStore.getState().sendRuleChatMessage(fieldId, 'do it', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;
    expect(assistant.contentType).toBe('text');
  });
});

describe('confirmRuleProposal', () => {
  it('creates a Rule linked to the field, but writes no field value yet', async () => {
    stubClaude([VALID_PROPOSAL]);
    addFieldWithValue('Бруто површина', 'number', '120');
    const fieldId = addFieldWithValue('Нето површина');
    useWorkspaceStore.getState().sendRuleChatMessage(fieldId, 'double it', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;

    useWorkspaceStore.getState().confirmRuleProposal(assistant.id);

    const rules = Object.values(useWorkspaceStore.getState().rules);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ fieldId, sourceInstruction: 'double it', status: 'valid', lastResult: '240', enabled: true });
    expect(useWorkspaceStore.getState().fieldDefinitions[fieldId].ruleIds).toEqual([rules[0].id]);
    expect((useWorkspaceStore.getState().messages[assistant.id].content as { confirmed?: boolean }).confirmed).toBe(true);

    // No field value written by confirming — that is applyRuleValue's job, not this one.
    expect(Object.values(useWorkspaceStore.getState().fieldValues).some((v) => v.fieldId === fieldId)).toBe(false);
  });

  it('is a no-op for a failed test result or an already-confirmed proposal', async () => {
    stubClaude([JSON.stringify({ text: '```json\n{"explanation":"Broken.","expression":"undefinedVar + 1","usesFieldKeys":[]}\n```' })]);
    const fieldId = addFieldWithValue('x');
    useWorkspaceStore.getState().sendRuleChatMessage(fieldId, 'do it', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;

    useWorkspaceStore.getState().confirmRuleProposal(assistant.id);
    expect(Object.values(useWorkspaceStore.getState().rules)).toHaveLength(0);
  });
});

describe('applyRuleValue', () => {
  it('writes the field as a computed value and invalidates it when an input later changes', async () => {
    stubClaude([VALID_PROPOSAL]);
    const grossId = addFieldWithValue('Бруто површина', 'number', '120');
    const netId = addFieldWithValue('Нето површина', 'number');
    useWorkspaceStore.getState().sendRuleChatMessage(netId, 'double it', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;
    useWorkspaceStore.getState().confirmRuleProposal(assistant.id);
    const rule = Object.values(useWorkspaceStore.getState().rules)[0];

    useWorkspaceStore.getState().applyRuleValue(rule.id);
    const written = Object.values(useWorkspaceStore.getState().fieldValues).find((v) => v.fieldId === netId)!;
    expect(written.value).toEqual({ type: 'number', number: 240 });
    expect(written.status).toBe('needs_review');
    const source = written.sourceHistory[written.sourceHistory.length - 1];
    expect(source).toMatchObject({ kind: 'computed', ruleId: rule.id, formula: 'Бруто_површина * 2' });

    // The existing §2 dependency-invalidation machinery (data/values.ts, unmodified by Rule
    // Chat) only re-flags a computed value once it has moved off needs_review — a fresh one
    // starts there already. Move it off directly to exercise that this rule-produced source
    // shape (kind: 'computed', inputFieldIds) is recognized by that pre-existing machinery.
    useWorkspaceStore.setState((s) => ({
      fieldValues: { ...s.fieldValues, [written.id]: { ...s.fieldValues[written.id], status: 'verified' } },
    }));
    useWorkspaceStore.getState().setFieldValue(grossId, { scopeType: 'project', scopeId: activeProjectId() }, { type: 'number', number: 200 });
    const afterInputChange = useWorkspaceStore.getState().fieldValues[written.id];
    expect(afterInputChange.status).toBe('needs_review');
  });

  it('never writes the field when the re-test fails, only marks the rule as errored', () => {
    const fieldId = addFieldWithValue('x');
    const rule: import('./schema').Rule = {
      id: 'rule-broken',
      fieldId,
      sourceInstruction: 'test',
      executableDefinition: { expression: 'noSuchVar', inputFieldIds: [] },
      enabled: true,
      status: 'valid',
    };
    useWorkspaceStore.setState((s) => ({
      rules: { ...s.rules, [rule.id]: rule },
      fieldDefinitions: { ...s.fieldDefinitions, [fieldId]: { ...s.fieldDefinitions[fieldId], ruleIds: [rule.id] } },
    }));

    useWorkspaceStore.getState().applyRuleValue(rule.id);
    expect(Object.values(useWorkspaceStore.getState().fieldValues)).toHaveLength(0);
    expect(useWorkspaceStore.getState().rules[rule.id].status).toBe('error');
  });

  it('is a no-op for a disabled rule', () => {
    const fieldId = addFieldWithValue('x');
    const rule: import('./schema').Rule = {
      id: 'rule-disabled',
      fieldId,
      sourceInstruction: 'test',
      executableDefinition: { expression: '"y"', inputFieldIds: [] },
      enabled: false,
      status: 'valid',
    };
    useWorkspaceStore.setState((s) => ({ rules: { ...s.rules, [rule.id]: rule } }));
    useWorkspaceStore.getState().applyRuleValue(rule.id);
    expect(Object.values(useWorkspaceStore.getState().fieldValues)).toHaveLength(0);
  });
});

describe('testRule', () => {
  it('updates rule status/lastResult without writing any field value', () => {
    const fieldId = addFieldWithValue('x');
    const rule: import('./schema').Rule = {
      id: 'rule-1',
      fieldId,
      sourceInstruction: 'test',
      executableDefinition: { expression: '2 + 2', inputFieldIds: [] },
      enabled: true,
      status: 'idle',
    };
    useWorkspaceStore.setState((s) => ({ rules: { ...s.rules, [rule.id]: rule } }));

    useWorkspaceStore.getState().testRule(rule.id);
    expect(useWorkspaceStore.getState().rules[rule.id]).toMatchObject({ status: 'valid', lastResult: '4' });
    expect(Object.values(useWorkspaceStore.getState().fieldValues)).toHaveLength(0);
  });
});

describe('toggleRuleEnabled / deleteRule / setRuleExpression', () => {
  it('toggles enabled', () => {
    const fieldId = addFieldWithValue('x');
    const rule: import('./schema').Rule = {
      id: 'rule-1',
      fieldId,
      sourceInstruction: 'test',
      executableDefinition: { expression: '1', inputFieldIds: [] },
      enabled: true,
      status: 'valid',
    };
    useWorkspaceStore.setState((s) => ({ rules: { ...s.rules, [rule.id]: rule } }));
    useWorkspaceStore.getState().toggleRuleEnabled(rule.id);
    expect(useWorkspaceStore.getState().rules[rule.id].enabled).toBe(false);
  });

  it('deletes the rule and strips it from the owning field', () => {
    const fieldId = addFieldWithValue('x');
    const rule: import('./schema').Rule = {
      id: 'rule-1',
      fieldId,
      sourceInstruction: 'test',
      executableDefinition: { expression: '1', inputFieldIds: [] },
      enabled: true,
      status: 'valid',
    };
    useWorkspaceStore.setState((s) => ({
      rules: { ...s.rules, [rule.id]: rule },
      fieldDefinitions: { ...s.fieldDefinitions, [fieldId]: { ...s.fieldDefinitions[fieldId], ruleIds: [rule.id] } },
    }));
    useWorkspaceStore.getState().deleteRule(rule.id);
    expect(useWorkspaceStore.getState().rules[rule.id]).toBeUndefined();
    expect(useWorkspaceStore.getState().fieldDefinitions[fieldId].ruleIds).toEqual([]);
  });

  it('editing the expression resets status to idle and clears the prior result', () => {
    const fieldId = addFieldWithValue('x');
    const rule: import('./schema').Rule = {
      id: 'rule-1',
      fieldId,
      sourceInstruction: 'test',
      executableDefinition: { expression: '1', inputFieldIds: [] },
      enabled: true,
      status: 'valid',
      lastResult: '1',
    };
    useWorkspaceStore.setState((s) => ({ rules: { ...s.rules, [rule.id]: rule } }));
    useWorkspaceStore.getState().setRuleExpression(rule.id, '2');
    expect(useWorkspaceStore.getState().rules[rule.id]).toMatchObject({ status: 'idle', lastResult: undefined });
    expect((useWorkspaceStore.getState().rules[rule.id].executableDefinition as { expression: string }).expression).toBe('2');
  });
});

describe('regenerateRuleChatMessage', () => {
  it('replays the same prompt and preserves the field scope', async () => {
    stubClaude([JSON.stringify({ text: '```json\n{"explanation":"first","expression":"1","usesFieldKeys":[]}\n```' })]);
    const fieldId = addFieldWithValue('x');
    useWorkspaceStore.getState().sendRuleChatMessage(fieldId, 'p', 'claude-sonnet-5');
    await flushMicrotasks();
    const assistant = Object.values(useWorkspaceStore.getState().messages).find((m) => m.role === 'assistant')!;

    stubClaude([JSON.stringify({ text: '```json\n{"explanation":"second","expression":"2","usesFieldKeys":[]}\n```' })]);
    useWorkspaceStore.getState().regenerateRuleChatMessage(assistant.id);
    await flushMicrotasks();

    expect(calls).toHaveLength(1);
    expect(calls[0].messages).toEqual([{ role: 'user', content: 'p' }]);
    expect(useWorkspaceStore.getState().messages[assistant.id].scopeId).toBe(fieldId);
    expect((useWorkspaceStore.getState().messages[assistant.id].content as { explanation: string }).explanation).toBe('second');
  });
});
