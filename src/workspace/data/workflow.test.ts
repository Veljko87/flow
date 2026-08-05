import { describe, expect, it } from 'vitest';
import { buildWorkflowDefinition, newFieldDefinitionsFrom, parseWorkflowDefinition, WORKFLOW_FORMAT_VERSION } from './workflow';
import { DEFAULT_DOCUMENT_SETTINGS } from '../schema';
import type { FieldDefinition } from './types';

const settings = { ...DEFAULT_DOCUMENT_SETTINGS, margins: { ...DEFAULT_DOCUMENT_SETTINGS.margins } };

function field(overrides: Partial<FieldDefinition> = {}): FieldDefinition {
  return {
    id: 'field-1',
    packId: '',
    key: 'Инвеститор',
    sectionKey: 'project',
    order: 0,
    valueType: 'text',
    scopeType: 'project',
    required: false,
    ruleIds: [],
    ...overrides,
  };
}

describe('buildWorkflowDefinition', () => {
  it('captures phases in order, each with its documents in order', () => {
    const wf = buildWorkflowDefinition(
      'Serbian AEC',
      [
        { name: 'ПЗИ', order: 1, documentIds: ['d2'] },
        { name: 'ИДР', order: 0, documentIds: ['d1'] },
      ],
      {
        d1: { id: 'd1', name: 'ИДР документ', order: 0, settings },
        d2: { id: 'd2', name: 'ПЗИ документ', order: 0, settings },
      },
      [],
      '2026-01-01T00:00:00.000Z',
    );
    expect(wf.formatVersion).toBe(WORKFLOW_FORMAT_VERSION);
    expect(wf.phases.map((p) => p.name)).toEqual(['ИДР', 'ПЗИ']);
    expect(wf.phases[0].documents.map((d) => d.name)).toEqual(['ИДР документ']);
  });

  it('captures field definitions, never field values', () => {
    const wf = buildWorkflowDefinition('x', [], {}, [field({ key: 'Спратност' })], '2026-01-01T00:00:00.000Z');
    expect(wf.fieldDefinitions).toEqual([
      { key: 'Спратност', sectionKey: 'project', valueType: 'text', namespace: undefined, required: false, order: 0, scopeType: 'project' },
    ]);
  });
});

describe('parseWorkflowDefinition', () => {
  it('round-trips a built definition', () => {
    const wf = buildWorkflowDefinition('x', [], {}, [field()], '2026-01-01T00:00:00.000Z');
    expect(parseWorkflowDefinition(JSON.parse(JSON.stringify(wf)))).toEqual(wf);
  });

  it('returns null (never throws) for malformed or version-mismatched input', () => {
    expect(parseWorkflowDefinition({ not: 'a workflow' })).toBeNull();
    expect(parseWorkflowDefinition(null)).toBeNull();
    expect(parseWorkflowDefinition('not even an object')).toBeNull();
    expect(parseWorkflowDefinition({ formatVersion: 999, name: 'x', savedAt: 'x', phases: [], fieldDefinitions: [] })).toBeNull();
  });
});

describe('newFieldDefinitionsFrom', () => {
  it('skips a field that already exists at the same key + scope, keeps the rest', () => {
    const wf = buildWorkflowDefinition(
      'x',
      [],
      {},
      [field({ key: 'Инвеститор' }), field({ id: 'field-2', key: 'Спратност' })],
      '2026-01-01T00:00:00.000Z',
    );
    const existing = [field({ key: 'Инвеститор' })];
    const result = newFieldDefinitionsFrom(wf, existing);
    expect(result).toEqual([
      { key: 'Спратност', sectionKey: 'project', valueType: 'text', namespace: undefined, required: false, scopeType: 'project' },
    ]);
  });

  it('does not skip the same key at a different scope', () => {
    const wf = buildWorkflowDefinition('x', [], {}, [field({ key: 'x', scopeType: 'phase' })], '2026-01-01T00:00:00.000Z');
    const existing = [field({ key: 'x', scopeType: 'project' })];
    expect(newFieldDefinitionsFrom(wf, existing)).toHaveLength(1);
  });
});
