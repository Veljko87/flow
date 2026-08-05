import { describe, expect, it } from 'vitest';
import { buildRuleChatSystemPrompt, parseRuleProposal, testRuleExpression } from './ruleChat';

const project = { aiInstructions: '', aiInstructionsEnabled: false };
const field = { key: 'Спратност', valueText: '' };

describe('buildRuleChatSystemPrompt', () => {
  it('names the target field and its current value', () => {
    const prompt = buildRuleChatSystemPrompt(project, { key: 'Спратност', valueText: 'П+2' }, [], [], '');
    expect(prompt).toContain('"Спратност"');
    expect(prompt).toContain('current value: П+2');
  });

  it('lists available fields as variables, or says none are available', () => {
    const withFields = buildRuleChatSystemPrompt(project, field, [{ key: 'Бруто површина', varName: 'Бруто_површина', valueText: '120' }], [], '');
    expect(withFields).toContain('Бруто површина → variable Бруто_површина = 120');

    const withoutFields = buildRuleChatSystemPrompt(project, field, [], [], '');
    expect(withoutFields).toContain('No other Nominal Data fields are available to reference.');
  });

  it('lists available function-pack names, or says none are registered', () => {
    const withFuncs = buildRuleChatSystemPrompt(project, field, [], ['PARSE_SPRATNOST', 'CALCULATE_PM'], '');
    expect(withFuncs).toContain('PARSE_SPRATNOST, CALCULATE_PM');
    const withoutFuncs = buildRuleChatSystemPrompt(project, field, [], [], '');
    expect(withoutFuncs).toContain('No function packs are registered.');
  });

  it('adds Global Knowledge only when non-blank', () => {
    const withGK = buildRuleChatSystemPrompt(project, field, [], [], 'Max height 12m.');
    expect(withGK).toContain('Global Knowledge');
    const withoutGK = buildRuleChatSystemPrompt(project, field, [], [], '');
    expect(withoutGK).not.toContain('Global Knowledge');
  });

  it('states the assistant never writes a value itself', () => {
    expect(buildRuleChatSystemPrompt(project, field, [], [], '')).toContain('never write a value yourself');
  });
});

describe('parseRuleProposal', () => {
  it('parses a fenced proposal', () => {
    const text = '```json\n{"explanation":"Doubles the input.","expression":"x * 2","usesFieldKeys":["x"]}\n```';
    expect(parseRuleProposal(text)).toEqual({ explanation: 'Doubles the input.', expression: 'x * 2', usesFieldKeys: ['x'] });
  });

  it('accepts raw JSON with no fence, and an empty usesFieldKeys array for a constant rule', () => {
    expect(parseRuleProposal('{"explanation":"Always П+2.","expression":"\\"П+2\\"","usesFieldKeys":[]}')).toEqual({
      explanation: 'Always П+2.',
      expression: '"П+2"',
      usesFieldKeys: [],
    });
  });

  it('returns null for prose, malformed JSON, or missing required fields', () => {
    expect(parseRuleProposal('I will just compute it.')).toBeNull();
    expect(parseRuleProposal('```json\n{not valid\n```')).toBeNull();
    expect(parseRuleProposal('{"explanation":"","expression":"x","usesFieldKeys":[]}')).toBeNull();
    expect(parseRuleProposal('{"explanation":"x","expression":"","usesFieldKeys":[]}')).toBeNull();
    expect(parseRuleProposal('{"explanation":"x","expression":"y"}')).toBeNull();
  });
});

describe('testRuleExpression', () => {
  it('evaluates successfully against the real sandboxed evaluator', () => {
    expect(testRuleExpression('x * 2', { x: 3 }, {})).toEqual({ ok: true, value: '6' });
  });

  it('can call a registered function-pack function', () => {
    expect(testRuleExpression('DOUBLE(x)', { x: 5 }, { DOUBLE: (n: number) => n * 2 })).toEqual({ ok: true, value: '10' });
  });

  it('returns a failure result rather than throwing on a bad expression', () => {
    const result = testRuleExpression('x.y.z', { x: 1 }, {});
    expect(result.ok).toBe(false);
  });

  it('returns a failure result for an unrestricted global, matching the sandbox rules', () => {
    const result = testRuleExpression('window', {}, {});
    expect(result.ok).toBe(false);
  });
});
