import { describe, expect, it } from 'vitest';
import {
  parseNominalDataDragPayload,
  resolvePromptPlaceholders,
  serializeNominalDataDragPayload,
} from './nominalDataDrag';
import type { EffectiveValue } from './resolve';

describe('serialize/parseNominalDataDragPayload', () => {
  it('round-trips a payload', () => {
    const payload = { fieldId: 'field-1', namespace: 'META', key: 'Спратност', currentValueText: 'П+2' };
    expect(parseNominalDataDragPayload(serializeNominalDataDragPayload(payload))).toEqual(payload);
  });

  it('returns null (never throws) for malformed or unrelated drag data', () => {
    expect(parseNominalDataDragPayload('not json')).toBeNull();
    expect(parseNominalDataDragPayload('{}')).toBeNull();
    expect(parseNominalDataDragPayload('{"fieldId":""}')).toBeNull();
    expect(parseNominalDataDragPayload('{"fieldId":"x","key":"y"}')).toBeNull(); // missing namespace/currentValueText
  });
});

function effective(key: string, text: string, namespace?: string): EffectiveValue {
  return {
    definition: { id: 'f', packId: '', key, sectionKey: 'project', order: 0, valueType: 'text', scopeType: 'project', required: false, ruleIds: [], namespace },
    value: { id: 'v', fieldId: 'f', scopeType: 'project', scopeId: 'p', value: { type: 'text', text }, status: 'draft', approval: { state: 'unapproved' }, sourceHistory: [{ kind: 'manual', enteredByUserId: 'u', enteredAt: 'now' }], createdAt: 'now', updatedAt: 'now' },
    inherited: false,
    status: 'draft',
    text,
  };
}

describe('resolvePromptPlaceholders', () => {
  it('resolves a bare key', () => {
    expect(resolvePromptPlaceholders('Height is {{Спратност}}.', [effective('Спратност', 'П+2')])).toBe('Height is П+2.');
  });

  it('resolves a namespaced key, preferring it over a bare match', () => {
    const fields = [effective('Спратност', 'П+2', 'META')];
    expect(resolvePromptPlaceholders('{{META:Спратност}}', fields)).toBe('П+2');
  });

  it('leaves an unresolved placeholder exactly as written, never blanks it', () => {
    expect(resolvePromptPlaceholders('{{NoSuchField}}', [])).toBe('{{NoSuchField}}');
  });

  it('resolves multiple placeholders, using each field current at call time', () => {
    const fields = [effective('A', '1'), effective('B', '2')];
    expect(resolvePromptPlaceholders('{{A}} and {{B}}', fields)).toBe('1 and 2');
  });

  it('does not touch text with no placeholders', () => {
    expect(resolvePromptPlaceholders('plain text', [])).toBe('plain text');
  });
});
