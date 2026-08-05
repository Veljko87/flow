import { indexValuesByField, resolveField } from './resolve';
import type { ScopeChain } from './resolve';
import type { FieldDefinition, Individual, ScopedFieldValue } from './types';
import type { PhaseRef } from './dashboard';

/**
 * Deadlines (Nominal Data brief §3.3). A deadline is either a Nominal Data
 * date field whose definition opts in (`isDeadline: true`, pack-defined
 * `deadlineKind`), or a derived expiry on an entity — today that's
 * `Individual.licenceValidUntil`, the case AC 6 names explicitly.
 */

export const DUE_SOON_WINDOW_DAYS = 30;

export type DeadlineBucket = 'overdue' | 'due_soon' | 'upcoming';

export type FieldDeadline = {
  kind: 'field';
  definition: FieldDefinition;
  /** Set only when the field is itself phase-scoped — see the dedup note below. */
  phaseId?: string;
  phaseName?: string;
  date: string;
  daysRemaining: number;
  bucket: DeadlineBucket;
};

export type EntityDeadline = {
  kind: 'entity';
  entityType: 'individual';
  individual: Individual;
  deadlineKind: string;
  date: string;
  daysRemaining: number;
  bucket: DeadlineBucket;
};

export type Deadline = FieldDeadline | EntityDeadline;

/**
 * Buckets an ISO date against `now` at day granularity — comparing full
 * timestamps would make "due today" read as already overdue depending on the
 * time of day, which is not what a deadline list should show.
 */
export function bucketDeadline(
  isoDate: string,
  now: Date,
): { daysRemaining: number; bucket: DeadlineBucket } | null {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  const dayStart = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const daysRemaining = Math.round((dayStart(date) - dayStart(now)) / 86_400_000);
  const bucket: DeadlineBucket =
    daysRemaining < 0 ? 'overdue' : daysRemaining <= DUE_SOON_WINDOW_DAYS ? 'due_soon' : 'upcoming';
  return { daysRemaining, bucket };
}

/**
 * Field-based deadlines. A field scoped broader than `phase` resolves once —
 * its value is the same regardless of which phase asks, so iterating every
 * phase would show the identical date N times in what is a flat list, not
 * the per-phase matrix completeness uses.
 */
function computeFieldDeadlines(
  definitions: readonly FieldDefinition[],
  values: Record<string, ScopedFieldValue>,
  phases: readonly PhaseRef[],
  baseChain: Omit<ScopeChain, 'phaseId'>,
  now: Date,
): FieldDeadline[] {
  const deadlineDefs = definitions.filter((d) => d.valueType === 'date' && d.isDeadline === true);
  if (deadlineDefs.length === 0) return [];

  const byField = indexValuesByField(values);
  const out: FieldDeadline[] = [];
  const orderedPhases = [...phases].sort((a, b) => a.order - b.order);

  const push = (definition: FieldDefinition, effective: ReturnType<typeof resolveField>, phase?: PhaseRef) => {
    const fieldValue = effective.value?.value;
    if (fieldValue === undefined || fieldValue.type !== 'date') return;
    const bucketed = bucketDeadline(fieldValue.date, now);
    if (bucketed === null) return;
    out.push({
      kind: 'field',
      definition,
      phaseId: phase?.id,
      phaseName: phase?.name,
      date: fieldValue.date,
      ...bucketed,
    });
  };

  for (const definition of deadlineDefs) {
    const candidates = byField.get(definition.id) ?? [];
    if (definition.scopeType === 'phase') {
      for (const phase of orderedPhases) {
        push(definition, resolveField(definition, candidates, { ...baseChain, phaseId: phase.id }), phase);
      }
    } else {
      push(definition, resolveField(definition, candidates, baseChain));
    }
  }
  return out;
}

/** Entity-based deadlines — currently just `Individual.licenceValidUntil` (AC 6). */
function computeEntityDeadlines(individuals: readonly Individual[], now: Date): EntityDeadline[] {
  const out: EntityDeadline[] = [];
  for (const individual of individuals) {
    if (individual.licenceValidUntil === undefined) continue;
    const bucketed = bucketDeadline(individual.licenceValidUntil, now);
    if (bucketed === null) continue;
    out.push({
      kind: 'entity',
      entityType: 'individual',
      individual,
      deadlineKind: 'licence',
      date: individual.licenceValidUntil,
      ...bucketed,
    });
  }
  return out;
}

export function computeDeadlines(
  definitions: readonly FieldDefinition[],
  values: Record<string, ScopedFieldValue>,
  phases: readonly PhaseRef[],
  baseChain: Omit<ScopeChain, 'phaseId'>,
  individuals: readonly Individual[],
  now: Date,
): Deadline[] {
  return [
    ...computeFieldDeadlines(definitions, values, phases, baseChain, now),
    ...computeEntityDeadlines(individuals, now),
  ];
}

/** Soonest first; overdue (most negative) sorts ahead of everything upcoming. */
export function sortDeadlines(deadlines: readonly Deadline[]): Deadline[] {
  return [...deadlines].sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function groupDeadlinesByBucket(deadlines: readonly Deadline[]): Record<DeadlineBucket, Deadline[]> {
  const groups: Record<DeadlineBucket, Deadline[]> = { overdue: [], due_soon: [], upcoming: [] };
  for (const deadline of sortDeadlines(deadlines)) groups[deadline.bucket].push(deadline);
  return groups;
}
