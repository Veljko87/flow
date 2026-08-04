import { describe, expect, it } from 'vitest';
import { buildNominalDataChatSystemPrompt, parseProposalResponse } from './nominalDataChat';

describe('buildNominalDataChatSystemPrompt', () => {
  const project = { aiInstructions: '', aiInstructionsEnabled: false };

  it('always includes the Nominal Data snapshot, even when empty', () => {
    const withData = buildNominalDataChatSystemPrompt(project, 'Град: Београд', '', false);
    expect(withData).toContain('Град: Београд');

    const empty = buildNominalDataChatSystemPrompt(project, '', '', false);
    expect(empty).toContain('(none yet)');
  });

  it('adds Global Knowledge only when non-blank', () => {
    const withGK = buildNominalDataChatSystemPrompt(project, '', 'Max height 12m.', false);
    expect(withGK).toContain('Global Knowledge');
    const withoutGK = buildNominalDataChatSystemPrompt(project, '', '', false);
    expect(withoutGK).not.toContain('Global Knowledge');
  });

  it('adds the propose instruction only in propose mode', () => {
    const asked = buildNominalDataChatSystemPrompt(project, '', '', true);
    const notAsked = buildNominalDataChatSystemPrompt(project, '', '', false);
    expect(asked).toContain('```json');
    expect(notAsked).not.toContain('```json');
  });

  it('states the chat never overwrites data itself', () => {
    expect(buildNominalDataChatSystemPrompt(project, '', '', false)).toContain('never change data yourself');
  });
});

describe('parseProposalResponse', () => {
  it('parses a fenced proposals block', () => {
    const text = '```json\n{"proposals":[{"key":"Гросс површина","proposedValue":"4280.50","source":"schedule.xlsx","confidence":"high"}]}\n```';
    expect(parseProposalResponse(text)).toEqual({
      proposals: [{ key: 'Гросс површина', proposedValue: '4280.50', source: 'schedule.xlsx', confidence: 'high', currentValue: undefined }],
    });
  });

  it('accepts raw JSON with no fence', () => {
    expect(parseProposalResponse('{"proposals":[{"key":"x","proposedValue":"y"}]}')).toEqual({
      proposals: [{ key: 'x', proposedValue: 'y', currentValue: undefined, source: undefined, confidence: undefined }],
    });
  });

  it('returns null for prose, malformed JSON, or a missing proposals array', () => {
    expect(parseProposalResponse('I have no proposals.')).toBeNull();
    expect(parseProposalResponse('```json\n{not valid\n```')).toBeNull();
    expect(parseProposalResponse('{"other": []}')).toBeNull();
    expect(parseProposalResponse('{"proposals": []}')).toBeNull();
  });

  it('rejects a proposal entry missing a required field rather than dropping it silently', () => {
    expect(parseProposalResponse('{"proposals":[{"key":"x"}]}')).toBeNull();
    expect(parseProposalResponse('{"proposals":[{"proposedValue":"y"}]}')).toBeNull();
  });
});
