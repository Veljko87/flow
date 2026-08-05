/**
 * Data Overview dashboard computations (Nominal Data brief §3). The dashboard
 * component is a thin, read-only view over these — the numbers it shows are
 * tested here without rendering anything.
 */
import { describe, expect, it } from 'vitest';
import {
  completenessPercent,
  computeCompleteness,
  computeExportBlockers,
  computeMissingRequiredFields,
  computeSourceBreakdown,
  exportBlockerSummary,
  matchesDataViewFilter,
} from './dashboard';
import { resolveField } from './resolve';
import { approveValue, createExtractedValue, createManualValue } from './values';
import type { FieldDefinition, ScopedFieldValue } from './types';

const T0 = '2026-01-01T00:00:00Z';

const extraction = {
  documentAssetId: 'asset-1',
  documentName: 'plan.pdf',
  rawSnippet: '60%',
  model: 'claude-sonnet-5',
  extractedAt: T0,
};

function definition(over: Partial<FieldDefinition> = {}): FieldDefinition {
  return {
    id: 'f1',
    packId: '',
    key: 'Field',
    sectionKey: 'project',
    order: 0,
    valueType: 'text',
    scopeType: 'project',
    required: false,
    ruleIds: [],
    ...over,
  };
}

function byId(values: ScopedFieldValue[]): Record<string, ScopedFieldValue> {
  return Object.fromEntries(values.map((v) => [v.id, v]));
}

describe('computeCompleteness', () => {
  it('counts required-total/filled, unapproved, unverified extraction, conflicted, and stale', () => {
    const definitions = [
      definition({ id: 'req-filled', required: true }),
      definition({ id: 'req-missing', required: true }),
      definition({ id: 'optional', required: false }),
    ];
    const filled = createManualValue({ fieldId: 'req-filled', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'x' }, T0);
    const optional = createExtractedValue({ fieldId: 'optional', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'y' }, extraction, T0);
    const values = byId([filled, optional]);
    const chain = { projectId: 'p1', phaseId: 'ph1' };

    const metrics = computeCompleteness(definitions, values, chain);
    expect(metrics.requiredTotal).toBe(2);
    expect(metrics.requiredFilled).toBe(1);
    // Both values are unapproved (neither has been through approveValue).
    expect(metrics.unapproved).toBe(2);
    expect(metrics.unverifiedExtraction).toBe(1);
    expect(metrics.conflicted).toBe(0);
    expect(metrics.stale).toBe(0);
  });

  it('does not count an approved value as unapproved', () => {
    const definitions = [definition({ required: true })];
    const value = approveValue(
      createManualValue({ fieldId: 'f1', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'x' }, T0),
      T0,
    );
    const metrics = computeCompleteness(definitions, byId([value]), { projectId: 'p1', phaseId: 'ph1' });
    expect(metrics.unapproved).toBe(0);
  });
});

describe('completenessPercent', () => {
  it('reads as fully complete when nothing is required', () => {
    expect(completenessPercent({ requiredTotal: 0, requiredFilled: 0, unapproved: 0, unverifiedExtraction: 0, conflicted: 0, stale: 0 })).toBe(100);
  });

  it('rounds the filled/total ratio', () => {
    expect(completenessPercent({ requiredTotal: 3, requiredFilled: 1, unapproved: 0, unverifiedExtraction: 0, conflicted: 0, stale: 0 })).toBe(33);
  });
});

describe('computeMissingRequiredFields', () => {
  it('reports a required field missing in one phase but present in another, ordered by phase', () => {
    const definitions = [definition({ id: 'f1', required: true })];
    // Present at phase ph1 only.
    const value = createManualValue({ fieldId: 'f1', scopeType: 'phase', scopeId: 'ph1' }, { type: 'text', text: 'x' }, T0);
    const phases = [
      { id: 'ph2', name: 'ПГД', order: 1 },
      { id: 'ph1', name: 'ИДР', order: 0 },
    ];
    const missing = computeMissingRequiredFields(definitions, byId([value]), phases, { projectId: 'p1' });
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ phaseId: 'ph2', phaseName: 'ПГД' });
  });

  it('ignores optional fields entirely', () => {
    const definitions = [definition({ required: false })];
    const missing = computeMissingRequiredFields(definitions, {}, [{ id: 'ph1', name: 'ИДР', order: 0 }], { projectId: 'p1' });
    expect(missing).toEqual([]);
  });
});

describe('computeSourceBreakdown', () => {
  it('counts by source kind and calls out unverified extractions', () => {
    const manual = createManualValue({ fieldId: 'f1', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'a' }, T0);
    const extracted = createExtractedValue({ fieldId: 'f2', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'b' }, extraction, T0);
    const breakdown = computeSourceBreakdown(byId([manual, extracted]));
    expect(breakdown.manual).toBe(1);
    expect(breakdown.ai_extraction).toBe(1);
    expect(breakdown.computed).toBe(0);
    expect(breakdown.unverifiedExtraction).toBe(1);
  });
});

describe('export readiness', () => {
  it('reports nothing blocks export on a clean workspace', () => {
    const blockers = computeExportBlockers({}, {}, []);
    expect(exportBlockerSummary(blockers)).toBe('Nothing currently blocks export.');
  });

  it('summarizes conflicted, stale, unapproved-required, and missing-required together', () => {
    const definitions = {
      req: definition({ id: 'req', required: true }),
      reqUnapproved: definition({ id: 'reqUnapproved', required: true }),
    };
    const conflicted: ScopedFieldValue = {
      ...createManualValue({ fieldId: 'req', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'x' }, T0),
      status: 'conflicted',
    };
    const stale: ScopedFieldValue = {
      ...createExtractedValue({ fieldId: 'other', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'y' }, extraction, T0),
      status: 'stale',
    };
    // Required, present, plain draft — not conflicted/stale, just never approved.
    const unapproved = createManualValue(
      { fieldId: 'reqUnapproved', scopeType: 'project', scopeId: 'p1' },
      { type: 'text', text: 'z' },
      T0,
    );
    const values = byId([conflicted, stale, unapproved]);
    const missing = [{ definition: definitions.req, phaseId: 'ph1', phaseName: 'ИДР' }];

    const blockers = computeExportBlockers(definitions, values, missing);
    // The conflicted value is required and unapproved too, but its fix is
    // resolving the conflict — it must not also inflate unapprovedRequired.
    expect(blockers).toEqual({ conflicted: 1, stale: 1, unapprovedRequired: 1, missingRequired: 1 });
    expect(exportBlockerSummary(blockers)).toBe('1 required field empty, 1 conflicted, 1 stale, 1 required field unapproved.');
  });
});

describe('matchesDataViewFilter', () => {
  const chain = { projectId: 'p1', phaseId: 'ph1' };

  it('passes everything when there is no filter', () => {
    const def = definition();
    const effective = resolveField(def, [], chain);
    expect(matchesDataViewFilter(null, def, effective)).toBe(true);
  });

  it('narrows by section', () => {
    const inSection = definition({ sectionKey: 'plans' });
    const outOfSection = definition({ sectionKey: 'project' });
    const filter = { label: 'Планови', sectionKey: 'plans' };
    expect(matchesDataViewFilter(filter, inSection, resolveField(inSection, [], chain))).toBe(true);
    expect(matchesDataViewFilter(filter, outOfSection, resolveField(outOfSection, [], chain))).toBe(false);
  });

  it('narrows by status', () => {
    const def = definition({ required: true });
    const effective = resolveField(def, [], chain); // no value → status 'empty'
    expect(matchesDataViewFilter({ label: 'Missing', status: 'empty' }, def, effective)).toBe(true);
    expect(matchesDataViewFilter({ label: 'Draft', status: 'draft' }, def, effective)).toBe(false);
  });

  it('a field-id jump ignores every other criterion', () => {
    const def = definition({ id: 'target', sectionKey: 'plans' });
    const effective = resolveField(def, [], chain);
    expect(matchesDataViewFilter({ label: 'Go to field', fieldId: 'target', status: 'conflicted' }, def, effective)).toBe(true);
    expect(matchesDataViewFilter({ label: 'Go to field', fieldId: 'other' }, def, effective)).toBe(false);
  });

  it('narrows to unverified extractions specifically, not every ai_extraction value', () => {
    const def = definition();
    const extracted = createExtractedValue({ fieldId: 'f1', scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'x' }, extraction, T0);
    const confirmed: ScopedFieldValue = { ...extracted, status: 'verified' };
    const filter = { label: 'AI-extracted, unverified', unverifiedExtractionOnly: true };
    expect(matchesDataViewFilter(filter, def, resolveField(def, [extracted], chain))).toBe(true);
    expect(matchesDataViewFilter(filter, def, resolveField(def, [confirmed], chain))).toBe(false);
  });
});
