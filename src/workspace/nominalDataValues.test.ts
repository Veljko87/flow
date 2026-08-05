/**
 * Nominal Data — status/approval/source transitions and scope resolution.
 *
 * These tests encode the rules the product's trustworthiness rests on: an
 * AI-extracted value cannot promote itself, a correction never erases what the
 * machine claimed, and replacing a source document makes everything that came
 * out of it visibly stale. They are written as behaviour rather than as shape
 * assertions, because a shape that is right but a rule that is wrong would ship
 * a document set someone signs.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  approveValue,
  confirmValue,
  correctValue,
  createExtractedValue,
  createManualValue,
  initialStatus,
  invalidateDependents,
  isSourcedFromAsset,
  isUnverifiedExtraction,
  markValuesStaleForAsset,
  revokeApproval,
} from './data/values';
import {
  buildValueProvenance,
  resolveAllFields,
  resolveField,
  toResolveSources,
  traceField,
} from './data/resolve';
import { currentSource, EmptySourceHistoryError, originalExtraction, scopedFieldValueSchema } from './data/types';
import type { FieldDefinition, ScopedFieldValue } from './data/types';
import { resolveTemplate } from '../engine/template';
import { useWorkspaceStore } from './useWorkspaceStore';
import { createEmptyWorkspace } from './schema';

const T0 = '2026-01-01T00:00:00Z';
const T1 = '2026-02-01T00:00:00Z';
const T2 = '2026-03-01T00:00:00Z';

const scope = { fieldId: 'f1', scopeType: 'project' as const, scopeId: 'p1' };

const extraction = {
  documentAssetId: 'asset-plan',
  documentName: 'ПГД план.pdf',
  pageNumber: 4,
  rawSnippet: 'максимални индекс заузетости 60%',
  model: 'claude-sonnet-5',
  confidence: 0.82,
  extractedAt: T0,
};

/* ------------------------------------------------------------------ */
/* Entry statuses                                                      */
/* ------------------------------------------------------------------ */

describe('initial status by source kind', () => {
  it('starts manual values at draft and extracted values at needs_review', () => {
    expect(initialStatus({ kind: 'manual', enteredByUserId: 'u', enteredAt: T0 })).toBe('draft');
    expect(initialStatus({ kind: 'ai_extraction', ...extraction })).toBe('needs_review');
  });

  it('never starts any source kind at verified or approved', () => {
    const manual = createManualValue(scope, { type: 'text', text: 'x' }, T0);
    const extracted = createExtractedValue(scope, { type: 'text', text: '60%' }, extraction, T0);
    for (const value of [manual, extracted]) {
      expect(value.status).not.toBe('verified');
      expect(value.approval.state).toBe('unapproved');
      // AC 1: a source is present from the moment the value exists.
      expect(value.sourceHistory).toHaveLength(1);
      expect(scopedFieldValueSchema.safeParse(value).success).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ */
/* AC 1 — a value is never left without a source                       */
/* ------------------------------------------------------------------ */

describe('sourceHistory invariant', () => {
  it('rejects a hand-built ScopedFieldValue with an empty sourceHistory, and currentSource refuses to guess', () => {
    const broken = { ...createManualValue(scope, { type: 'text', text: 'x' }, T0), sourceHistory: [] };
    expect(scopedFieldValueSchema.safeParse(broken).success).toBe(false);
    expect(() => currentSource(broken as ScopedFieldValue)).toThrow(EmptySourceHistoryError);
  });
});

/* ------------------------------------------------------------------ */
/* AC 2 / AC 3 — extraction cannot self-promote; history is append-only */
/* ------------------------------------------------------------------ */

describe('AI-extracted values', () => {
  const extracted = createExtractedValue(scope, { type: 'text', text: '60%' }, extraction, T0);

  it('carries the document, page, and verbatim snippet needed to check it (AC 2)', () => {
    const source = currentSource(extracted);
    expect(source.kind).toBe('ai_extraction');
    if (source.kind !== 'ai_extraction') throw new Error('expected an extraction source');
    expect(source.documentName).toBe('ПГД план.pdf');
    expect(source.pageNumber).toBe(4);
    expect(source.rawSnippet).toBe('максимални индекс заузетости 60%');
  });

  it('cannot reach approved without an explicit human action (AC 2)', () => {
    expect(extracted.approval.state).toBe('unapproved');
    // Confirming verifies but deliberately does not approve — separate axes.
    expect(confirmValue(extracted, T1).approval.state).toBe('unapproved');
    expect(approveValue(extracted, T1, 'user-7').approval).toMatchObject({
      state: 'approved',
      approvedByUserId: 'user-7',
      approvedAt: T1,
    });
  });

  it('preserves the extraction record when confirmed (§2.1)', () => {
    const confirmed = confirmValue(extracted, T1, 'user-7');
    expect(confirmed.status).toBe('verified');
    expect(confirmed.sourceHistory).toHaveLength(2);
    expect(confirmed.sourceHistory[0].kind).toBe('ai_extraction');
    expect(confirmed.sourceHistory[1]).toMatchObject({ kind: 'manual', verification: true });
    expect(originalExtraction(confirmed)?.rawSnippet).toBe('максимални индекс заузетости 60%');
  });

  it('preserves the extraction record when corrected (AC 3)', () => {
    const corrected = correctValue(extracted, { type: 'text', text: '50%' }, T1, 'user-7');
    expect(corrected.value).toEqual({ type: 'text', text: '50%' });
    expect(corrected.status).toBe('draft');
    // Both halves of the story survive: what the machine said, and the fix.
    expect(corrected.sourceHistory).toHaveLength(2);
    expect(originalExtraction(corrected)?.rawSnippet).toBe('максимални индекс заузетости 60%');
    expect(currentSource(corrected).kind).toBe('manual');
  });

  it('drops approval when the value is corrected', () => {
    // An approval attests to a specific value; carrying it onto new content
    // would be a false record.
    const approved = approveValue(extracted, T1, 'user-7');
    expect(correctValue(approved, { type: 'text', text: '50%' }, T2).approval.state).toBe('unapproved');
  });

  it('counts as unverified until a human confirms it (§3.4)', () => {
    expect(isUnverifiedExtraction(extracted)).toBe(true);
    expect(isUnverifiedExtraction(confirmValue(extracted, T1))).toBe(false);
  });

  it('revokes approval on request without touching the history', () => {
    const approved = approveValue(extracted, T1);
    const revoked = revokeApproval(approved, T2);
    expect(revoked.approval.state).toBe('unapproved');
    expect(revoked.sourceHistory).toEqual(approved.sourceHistory);
  });
});

/* ------------------------------------------------------------------ */
/* AC 4 — replacing a source document                                  */
/* ------------------------------------------------------------------ */

describe('markValuesStaleForAsset', () => {
  function fixture(): Record<string, ScopedFieldValue> {
    const fromPlan = createExtractedValue(
      { ...scope, fieldId: 'f1' },
      { type: 'text', text: '60%' },
      extraction,
      T0,
    );
    const fromOther = createExtractedValue(
      { ...scope, fieldId: 'f2' },
      { type: 'text', text: '12m' },
      { ...extraction, documentAssetId: 'asset-other', documentName: 'other.pdf' },
      T0,
    );
    const typed = createManualValue({ ...scope, fieldId: 'f3' }, { type: 'text', text: 'Београд' }, T0);
    return { [fromPlan.id]: fromPlan, [fromOther.id]: fromOther, [typed.id]: typed };
  }

  it('flips only the values extracted from the replaced asset', () => {
    const values = fixture();
    const { values: next, affectedIds } = markValuesStaleForAsset(values, 'asset-plan', T1);
    expect(affectedIds).toHaveLength(1);
    expect(next[affectedIds[0]].status).toBe('stale');
    // Values from other documents, and hand-typed values, are untouched.
    for (const [id, value] of Object.entries(next)) {
      if (id === affectedIds[0]) continue;
      expect(value.status).not.toBe('stale');
      expect(value).toBe(values[id]);
    }
  });

  it('does not flip a value a human has since corrected by hand', () => {
    // Its current evidence is the person, not the document, so the replacement
    // says nothing about it — flipping it would make the stale count noise.
    const values = fixture();
    const [id, extracted] = Object.entries(values).find(([, v]) => isSourcedFromAsset(v, 'asset-plan'))!;
    values[id] = correctValue(extracted, { type: 'text', text: '50%' }, T1);

    const { affectedIds } = markValuesStaleForAsset(values, 'asset-plan', T2);
    expect(affectedIds).toEqual([]);
  });

  it('drops approval when a value goes stale', () => {
    const values = fixture();
    const [id, extracted] = Object.entries(values).find(([, v]) => isSourcedFromAsset(v, 'asset-plan'))!;
    values[id] = approveValue(extracted, T1);

    const { values: next } = markValuesStaleForAsset(values, 'asset-plan', T2);
    expect(next[id].status).toBe('stale');
    expect(next[id].approval.state).toBe('unapproved');
  });

  it('is idempotent — re-running finds nothing new', () => {
    const { values: once } = markValuesStaleForAsset(fixture(), 'asset-plan', T1);
    expect(markValuesStaleForAsset(once, 'asset-plan', T2).affectedIds).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* §2 — computed values follow their inputs                            */
/* ------------------------------------------------------------------ */

describe('invalidateDependents', () => {
  it('sends a computed value back to needs_review when an input changes', () => {
    const computed = createExtractedValue(scope, { type: 'text', text: 'x' }, extraction, T0);
    const withComputation: ScopedFieldValue = {
      ...computed,
      status: 'verified',
      approval: { state: 'approved', approvedByUserId: 'u', approvedAt: T0 },
      sourceHistory: [{ kind: 'computed', ruleId: 'r1', formula: 'a + b', inputFieldIds: ['fa', 'fb'] }],
    };
    const values = { [withComputation.id]: withComputation };

    const { values: next, affectedIds } = invalidateDependents(values, ['fb'], T1);
    expect(affectedIds).toEqual([withComputation.id]);
    expect(next[withComputation.id].status).toBe('needs_review');
    // The old approval was for the old result.
    expect(next[withComputation.id].approval.state).toBe('unapproved');
  });

  it('ignores computed values whose inputs did not change, and non-computed values', () => {
    const manual = createManualValue(scope, { type: 'text', text: 'x' }, T0);
    const computed: ScopedFieldValue = {
      ...manual,
      id: 'v-computed',
      sourceHistory: [{ kind: 'computed', ruleId: 'r1', formula: 'a', inputFieldIds: ['fa'] }],
    };
    const values = { [manual.id]: manual, 'v-computed': computed };
    expect(invalidateDependents(values, ['unrelated'], T1).affectedIds).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Scope resolution                                                    */
/* ------------------------------------------------------------------ */

function definition(over: Partial<FieldDefinition> = {}): FieldDefinition {
  return {
    id: 'f1',
    packId: 'serbian-aec',
    key: 'Град',
    sectionKey: 'project',
    order: 0,
    valueType: 'text',
    scopeType: 'project',
    required: false,
    ruleIds: [],
    ...over,
  };
}

describe('scope chain resolution', () => {
  const chain = { organizationId: 'org1', projectId: 'p1', phaseId: 'ph1', documentId: 'doc1' };

  const atOrg = createManualValue(
    { fieldId: 'f1', scopeType: 'organization', scopeId: 'org1' },
    { type: 'text', text: 'Ниш' },
    T0,
  );
  const atProject = createManualValue(
    { fieldId: 'f1', scopeType: 'project', scopeId: 'p1' },
    { type: 'text', text: 'Београд' },
    T0,
  );
  const atDocument = createManualValue(
    { fieldId: 'f1', scopeType: 'document', scopeId: 'doc1' },
    { type: 'text', text: 'Нови Сад' },
    T0,
  );

  it('lets the most specific scope win', () => {
    const result = resolveField(definition(), [atOrg, atProject, atDocument], chain);
    expect(result.text).toBe('Нови Сад');
    expect(result.scopeType).toBe('document');
    expect(result.inherited).toBe(false);
  });

  it('falls through to a broader scope and marks the value inherited', () => {
    const result = resolveField(definition(), [atOrg, atProject], chain);
    expect(result.text).toBe('Београд');
    expect(result.scopeType).toBe('project');
    // The user must be able to see this was not authored here.
    expect(result.inherited).toBe(true);
  });

  it('reports a required field with nothing behind it as empty', () => {
    const missing = resolveField(definition({ required: true }), [], chain);
    expect(missing.status).toBe('empty');
    expect(missing.value).toBeUndefined();
    expect(missing.text).toBe('');
  });

  it('ignores values scoped to a different phase or document', () => {
    const elsewhere = createManualValue(
      { fieldId: 'f1', scopeType: 'document', scopeId: 'other-doc' },
      { type: 'text', text: 'Крагујевац' },
      T0,
    );
    const result = resolveField(definition(), [atProject, elsewhere], chain);
    expect(result.text).toBe('Београд');
  });

  it('traces the full inheritance path, most specific last', () => {
    const trace = traceField(definition(), [atOrg, atProject, atDocument], chain);
    expect(trace.candidates.map((c) => c.scopeType)).toEqual(['organization', 'project', 'document']);
    expect(trace.candidates[trace.winnerIndex].text).toBe('Нови Сад');
  });

  it('resolves every definition in one pass', () => {
    const definitions = {
      f1: definition(),
      f2: definition({ id: 'f2', key: 'Улица', order: 1 }),
    };
    const values = { [atProject.id]: atProject };
    const all = resolveAllFields(definitions, values, chain);
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.definition.id === 'f1')?.text).toBe('Београд');
    expect(all.find((r) => r.definition.id === 'f2')?.value).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* Bridge into the placeholder resolver                                */
/* ------------------------------------------------------------------ */

describe('resolver integration', () => {
  const chain = { projectId: 'p1' };

  const definitions = {
    f1: definition({ id: 'f1', key: 'Град', namespace: 'МЕТА' }),
    f2: definition({ id: 'f2', key: 'Име улице', namespace: 'МЕТА', order: 1 }),
    f3: definition({ id: 'f3', key: 'Напомена', order: 2 }),
  };

  const grad = createManualValue(
    { fieldId: 'f1', scopeType: 'project', scopeId: 'p1' },
    { type: 'text', text: 'Београд' },
    T0,
  );
  const ulica = createManualValue(
    { fieldId: 'f2', scopeType: 'project', scopeId: 'p1' },
    { type: 'text', text: 'Кнеза Милоша' },
    T0,
  );

  const effective = () =>
    resolveAllFields(definitions, { [grad.id]: grad, [ulica.id]: ulica }, chain);

  it('groups fields into namespaced sources so {{МЕТА:key}} still pins one', () => {
    const sources = toResolveSources(effective());
    const meta = sources.find((s) => s.namespace === 'МЕТА');
    expect(meta?.entries).toEqual({ 'Град': 'Београд', 'Име улице': 'Кнеза Милоша' });
  });

  it('renders real Cyrillic placeholders end to end through the Phase 1 resolver', () => {
    const segments = resolveTemplate(
      '{{МЕТА:Град}}, {{МЕТА:Име улице}}',
      toResolveSources(effective()),
    );
    const text = segments.map((s) => (s.kind === 'text' ? s.text : '')).join('');
    expect(text).toBe('Београд, Кнеза Милоша');
  });

  it('leaves an unresolved field out so it renders a NOT FOUND chip, never empty', () => {
    // `Напомена` has a definition but no value anywhere in the chain.
    const segments = resolveTemplate('[{{Напомена}}]', toResolveSources(effective()));
    const missing = segments.filter((s) => s.kind === 'missing');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ key: 'Напомена' });
  });

  it('exposes status and origin per placeholder ref for preview badges', () => {
    const provenance = buildValueProvenance(effective());
    expect(provenance['МЕТА:Град']).toEqual({
      status: 'draft',
      sourceKind: 'manual',
      inherited: false,
    });
    // A field with no value contributes no entry rather than a fake one.
    expect(provenance['Напомена']).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* Store wiring                                                        */
/* ------------------------------------------------------------------ */

describe('workspace store value actions', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Тест'));
  });

  const at = { scopeType: 'project' as const, scopeId: 'p1' };

  it('creates a draft manual value on first edit and corrects it on the second', () => {
    const store = useWorkspaceStore.getState();
    store.setFieldValue('f1', at, { type: 'text', text: 'Београд' });

    const first = Object.values(useWorkspaceStore.getState().fieldValues)[0];
    expect(first.status).toBe('draft');
    expect(first.sourceHistory).toHaveLength(1);

    useWorkspaceStore.getState().setFieldValue('f1', at, { type: 'text', text: 'Нови Сад' });
    const values = Object.values(useWorkspaceStore.getState().fieldValues);
    // Same value, edited — not a second row.
    expect(values).toHaveLength(1);
    expect(values[0].value).toEqual({ type: 'text', text: 'Нови Сад' });
    expect(values[0].sourceHistory).toHaveLength(2);
  });

  it('records an extraction as needs_review and confirms it into verified', () => {
    useWorkspaceStore.getState().recordExtractedValue('f1', at, { type: 'text', text: '60%' }, extraction);
    const created = Object.values(useWorkspaceStore.getState().fieldValues)[0];
    expect(created.status).toBe('needs_review');

    useWorkspaceStore.getState().confirmFieldValue(created.id);
    const confirmed = useWorkspaceStore.getState().fieldValues[created.id];
    expect(confirmed.status).toBe('verified');
    expect(confirmed.approval.state).toBe('unapproved');
    expect(originalExtraction(confirmed)).toBeDefined();
  });

  it('keeps the extraction history when a re-extraction overwrites a value', () => {
    useWorkspaceStore.getState().recordExtractedValue('f1', at, { type: 'text', text: '60%' }, extraction);
    const created = Object.values(useWorkspaceStore.getState().fieldValues)[0];
    useWorkspaceStore.getState().recordExtractedValue('f1', at, { type: 'text', text: '55%' }, {
      ...extraction,
      rawSnippet: 'индекс заузетости 55%',
      extractedAt: T1,
    });
    const updated = useWorkspaceStore.getState().fieldValues[created.id];
    expect(updated.value).toEqual({ type: 'text', text: '55%' });
    expect(updated.sourceHistory).toHaveLength(2);
  });

  it('approves and revokes through the store', () => {
    useWorkspaceStore.getState().setFieldValue('f1', at, { type: 'text', text: 'x' });
    const id = Object.values(useWorkspaceStore.getState().fieldValues)[0].id;

    useWorkspaceStore.getState().approveFieldValue(id, 'checked against the plan');
    expect(useWorkspaceStore.getState().fieldValues[id].approval).toMatchObject({
      state: 'approved',
      note: 'checked against the plan',
    });

    useWorkspaceStore.getState().revokeFieldApproval(id);
    expect(useWorkspaceStore.getState().fieldValues[id].approval.state).toBe('unapproved');
  });

  it('flips values to stale when their source document is replaced (AC 4)', () => {
    useWorkspaceStore.getState().recordExtractedValue('f1', at, { type: 'text', text: '60%' }, extraction);
    useWorkspaceStore.getState().setFieldValue('f2', at, { type: 'text', text: 'typed' });

    const affected = useWorkspaceStore.getState().markAssetReplaced('asset-plan');
    expect(affected).toHaveLength(1);
    expect(useWorkspaceStore.getState().fieldValues[affected[0]].status).toBe('stale');

    const typed = Object.values(useWorkspaceStore.getState().fieldValues).find((v) => v.fieldId === 'f2');
    expect(typed?.status).toBe('draft');
  });

  it('ignores actions aimed at a value that does not exist', () => {
    const before = useWorkspaceStore.getState().fieldValues;
    useWorkspaceStore.getState().confirmFieldValue('nope');
    useWorkspaceStore.getState().approveFieldValue('nope');
    expect(useWorkspaceStore.getState().fieldValues).toBe(before);
  });

  it('records an uploaded image as both asset metadata and the field value (§4.1)', () => {
    useWorkspaceStore.getState().setImageFieldValue('f1', at, {
      assetId: 'asset-1',
      fileName: 'stamp.png',
      mimeType: 'image/png',
      width: 200,
      height: 100,
      byteSize: 4096,
      contentHash: 'deadbeef',
    });

    expect(useWorkspaceStore.getState().assets['asset-1']).toMatchObject({
      id: 'asset-1',
      fileName: 'stamp.png',
      mimeType: 'image/png',
      revision: 1,
    });
    const value = Object.values(useWorkspaceStore.getState().fieldValues)[0];
    expect(value.value).toEqual({
      type: 'image',
      image: {
        assetId: 'asset-1',
        fileName: 'stamp.png',
        mimeType: 'image/png',
        width: 200,
        height: 100,
        altText: undefined,
        caption: undefined,
      },
    });
    // It goes through setFieldValue, so it's a normal manual/draft value like any other.
    expect(value.status).toBe('draft');
  });
});

/* ------------------------------------------------------------------ */
/* Field definition CRUD (Nominal Data brief §12: add/rename/delete/reorder) */
/* ------------------------------------------------------------------ */

describe('workspace store field definition actions', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Тест'));
  });

  it('adds a field with generated id, defaulting to project scope and text type', () => {
    const store = useWorkspaceStore.getState();
    const id = store.addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    expect(id).not.toBe('');
    const definition = useWorkspaceStore.getState().fieldDefinitions[id];
    expect(definition).toMatchObject({ key: 'Град', sectionKey: 'project', scopeType: 'project', valueType: 'text' });
  });

  it('creates a deadline-marked date field (§3.3)', () => {
    const store = useWorkspaceStore.getState();
    const id = store.addFieldDefinition({
      key: 'Рок важења локацијских услова',
      sectionKey: 'project',
      valueType: 'date',
      isDeadline: true,
      deadlineKind: 'locational-conditions',
    });
    const definition = useWorkspaceStore.getState().fieldDefinitions[id];
    expect(definition).toMatchObject({ valueType: 'date', isDeadline: true, deadlineKind: 'locational-conditions' });
  });

  it('rejects a duplicate key within the same scope type', () => {
    const store = useWorkspaceStore.getState();
    store.addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    const secondId = store.addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    expect(secondId).toBe('');
    expect(Object.keys(useWorkspaceStore.getState().fieldDefinitions)).toHaveLength(1);
  });

  it('allows the same key at a different scope type', () => {
    const store = useWorkspaceStore.getState();
    store.addFieldDefinition({ key: 'Град', sectionKey: 'project', scopeType: 'project' });
    const id = store.addFieldDefinition({ key: 'Град', sectionKey: 'project', scopeType: 'document' });
    expect(id).not.toBe('');
  });

  it('renames a key, rejecting a rename that collides with a sibling', () => {
    const store = useWorkspaceStore.getState();
    const a = store.addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    const b = store.addFieldDefinition({ key: 'Улица', sectionKey: 'project' });

    store.renameFieldDefinitionKey(b, 'Насеље');
    expect(useWorkspaceStore.getState().fieldDefinitions[b].key).toBe('Насеље');

    store.renameFieldDefinitionKey(b, 'Град');
    // Would collide with `a` — rename rejected, previous key kept.
    expect(useWorkspaceStore.getState().fieldDefinitions[b].key).toBe('Насеље');
    expect(useWorkspaceStore.getState().fieldDefinitions[a].key).toBe('Град');
  });

  it('deletes a field and every value recorded against it', () => {
    const store = useWorkspaceStore.getState();
    const id = store.addFieldDefinition({ key: 'Град', sectionKey: 'project' });
    store.setFieldValue(id, { scopeType: 'project', scopeId: 'p1' }, { type: 'text', text: 'Београд' });
    expect(Object.values(useWorkspaceStore.getState().fieldValues)).toHaveLength(1);

    store.deleteFieldDefinition(id);
    expect(useWorkspaceStore.getState().fieldDefinitions[id]).toBeUndefined();
    expect(Object.values(useWorkspaceStore.getState().fieldValues)).toHaveLength(0);
  });

  it('reorders fields within their own section only', () => {
    const store = useWorkspaceStore.getState();
    const a = store.addFieldDefinition({ key: 'A', sectionKey: 'project' });
    const b = store.addFieldDefinition({ key: 'B', sectionKey: 'project' });
    const c = store.addFieldDefinition({ key: 'C', sectionKey: 'plans' });

    store.reorderFieldDefinition(b, 0);
    const state = useWorkspaceStore.getState().fieldDefinitions;
    expect(state[b].order).toBe(0);
    expect(state[a].order).toBe(1);
    // A field in a different section is untouched by the reorder.
    expect(state[c].order).toBe(0);
  });

  it('moves a field between sections, appended at the end of the destination (audit B3)', () => {
    const store = useWorkspaceStore.getState();
    store.addFieldDefinition({ key: 'A', sectionKey: 'project' });
    const moving = store.addFieldDefinition({ key: 'B', sectionKey: 'project' });
    store.addFieldDefinition({ key: 'C', sectionKey: 'plans' });
    store.addFieldDefinition({ key: 'D', sectionKey: 'plans' });

    store.moveFieldDefinitionToSection(moving, 'plans');
    const state = useWorkspaceStore.getState().fieldDefinitions;
    expect(state[moving].sectionKey).toBe('plans');
    expect(state[moving].order).toBe(2); // appended after C (0) and D (1)

    // The field's old section closes the gap in spirit — order values of the
    // remaining sibling are unaffected here since there's nothing after it,
    // but the moved field is definitely no longer counted as a project sibling.
    const projectSiblings = Object.values(state).filter((d) => d.sectionKey === 'project');
    expect(projectSiblings.map((d) => d.key)).toEqual(['A']);
  });

  it('moving a field to its own current section is a no-op', () => {
    const store = useWorkspaceStore.getState();
    const id = store.addFieldDefinition({ key: 'A', sectionKey: 'project' });
    const before = useWorkspaceStore.getState().fieldDefinitions[id];
    store.moveFieldDefinitionToSection(id, 'project');
    expect(useWorkspaceStore.getState().fieldDefinitions[id]).toEqual(before);
  });
});
