/**
 * Deadlines (Nominal Data brief §3.3, AC 6). `now` is always passed in
 * explicitly rather than read from the clock, so bucketing is deterministic.
 */
import { describe, expect, it } from 'vitest';
import { bucketDeadline, computeDeadlines, groupDeadlinesByBucket, sortDeadlines } from './deadlines';
import { createManualValue } from './values';
import type { FieldDefinition, Individual, ScopedFieldValue } from './types';

const NOW = new Date('2026-06-15T12:00:00Z');
const T0 = '2026-01-01T00:00:00Z';

function definition(over: Partial<FieldDefinition> = {}): FieldDefinition {
  return {
    id: 'f1',
    packId: '',
    key: 'Rok',
    sectionKey: 'project',
    order: 0,
    valueType: 'date',
    scopeType: 'project',
    required: false,
    ruleIds: [],
    isDeadline: true,
    deadlineKind: 'permit',
    ...over,
  };
}

function individual(over: Partial<Individual> = {}): Individual {
  return {
    id: 'ind1',
    organizationId: 'org1',
    fullName: 'Petar Petrović',
    professionalTitle: 'dipl.inž.arh.',
    licenceNumber: '123',
    licenceType: 'arch',
    ...over,
  };
}

function byId(values: ScopedFieldValue[]): Record<string, ScopedFieldValue> {
  return Object.fromEntries(values.map((v) => [v.id, v]));
}

describe('bucketDeadline', () => {
  it('buckets a past date as overdue', () => {
    const result = bucketDeadline('2026-01-01', NOW);
    expect(result?.bucket).toBe('overdue');
    expect(result?.daysRemaining).toBeLessThan(0);
  });

  it('buckets today as due_soon, not overdue', () => {
    const result = bucketDeadline('2026-06-15', NOW);
    expect(result).toEqual({ daysRemaining: 0, bucket: 'due_soon' });
  });

  it('buckets exactly 30 days out as due_soon, 31 as upcoming', () => {
    expect(bucketDeadline('2026-07-15', NOW)?.bucket).toBe('due_soon'); // 30 days
    expect(bucketDeadline('2026-07-16', NOW)?.bucket).toBe('upcoming'); // 31 days
  });

  it('returns null for an unparseable date rather than throwing', () => {
    expect(bucketDeadline('not-a-date', NOW)).toBeNull();
  });
});

describe('computeDeadlines — field-based', () => {
  const phases = [{ id: 'ph1', name: 'ИДР', order: 0 }];
  const baseChain = { projectId: 'p1' };

  it('ignores date fields that are not marked as deadlines', () => {
    const definitions = [definition({ isDeadline: false })];
    const value = createManualValue({ fieldId: 'f1', scopeType: 'project', scopeId: 'p1' }, { type: 'date', date: '2026-01-01' }, T0);
    const deadlines = computeDeadlines(definitions, byId([value]), phases, baseChain, [], NOW);
    expect(deadlines).toEqual([]);
  });

  it('resolves a project-scoped deadline field once, not once per phase', () => {
    const manyPhases = [
      { id: 'ph1', name: 'ИДР', order: 0 },
      { id: 'ph2', name: 'ПГД', order: 1 },
      { id: 'ph3', name: 'ПЗИ', order: 2 },
    ];
    const definitions = [definition({ scopeType: 'project' })];
    const value = createManualValue({ fieldId: 'f1', scopeType: 'project', scopeId: 'p1' }, { type: 'date', date: '2026-01-01' }, T0);
    const deadlines = computeDeadlines(definitions, byId([value]), manyPhases, baseChain, [], NOW);
    expect(deadlines).toHaveLength(1);
    expect(deadlines[0]).toMatchObject({ kind: 'field', phaseId: undefined, bucket: 'overdue' });
  });

  it('resolves a phase-scoped deadline field separately per phase', () => {
    const manyPhases = [
      { id: 'ph1', name: 'ИДР', order: 0 },
      { id: 'ph2', name: 'ПГД', order: 1 },
    ];
    const definitions = [definition({ scopeType: 'phase' })];
    const value = createManualValue({ fieldId: 'f1', scopeType: 'phase', scopeId: 'ph2' }, { type: 'date', date: '2026-01-01' }, T0);
    const deadlines = computeDeadlines(definitions, byId([value]), manyPhases, baseChain, [], NOW);
    // Only ph2 has a value; ph1 resolves to nothing and contributes no entry.
    expect(deadlines).toHaveLength(1);
    expect(deadlines[0]).toMatchObject({ phaseId: 'ph2', phaseName: 'ПГД' });
  });
});

describe('computeDeadlines — entity-based (AC 6)', () => {
  it('surfaces an expired licenceValidUntil as an overdue deadline', () => {
    const person = individual({ licenceValidUntil: '2025-01-01' });
    const deadlines = computeDeadlines([], {}, [], { projectId: 'p1' }, [person], NOW);
    expect(deadlines).toHaveLength(1);
    expect(deadlines[0]).toMatchObject({ kind: 'entity', deadlineKind: 'licence', bucket: 'overdue' });
  });

  it('ignores an individual with no licence expiry set', () => {
    const person = individual({ licenceValidUntil: undefined });
    expect(computeDeadlines([], {}, [], { projectId: 'p1' }, [person], NOW)).toEqual([]);
  });
});

describe('sortDeadlines / groupDeadlinesByBucket', () => {
  it('sorts soonest first and groups overdue ahead of upcoming', () => {
    const overdue = individual({ id: 'a', licenceValidUntil: '2026-01-01' });
    const upcoming = individual({ id: 'b', licenceValidUntil: '2027-01-01' });
    const dueSoon = individual({ id: 'c', licenceValidUntil: '2026-06-20' });
    const deadlines = computeDeadlines([], {}, [], { projectId: 'p1' }, [upcoming, overdue, dueSoon], NOW);

    const sorted = sortDeadlines(deadlines);
    expect(sorted.map((d) => (d as { individual: Individual }).individual.id)).toEqual(['a', 'c', 'b']);

    const grouped = groupDeadlinesByBucket(deadlines);
    expect(grouped.overdue).toHaveLength(1);
    expect(grouped.due_soon).toHaveLength(1);
    expect(grouped.upcoming).toHaveLength(1);
  });
});
