import { indexValuesByField, resolveField } from './resolve';
import type { EffectiveValue, ScopeChain } from './resolve';
import { isApproved, isUnverifiedExtraction } from './values';
import { currentSource, VALUE_SOURCE_KINDS } from './types';
import type { FieldDefinition, ScopedFieldValue, ValueStatus, ValueSourceKind } from './types';

/**
 * Pure computations behind the Data Overview dashboard (Nominal Data brief
 * §3). Kept out of the component so the numbers a user makes decisions from
 * are unit-testable without rendering anything — the dashboard itself is
 * "read-only and navigational" (§3), a thin view over these.
 */

export type PhaseRef = { id: string; name: string; order: number };

export type CompletenessMetrics = {
  requiredTotal: number;
  requiredFilled: number;
  unapproved: number;
  unverifiedExtraction: number;
  conflicted: number;
  stale: number;
};

const EMPTY_METRICS: CompletenessMetrics = {
  requiredTotal: 0,
  requiredFilled: 0,
  unapproved: 0,
  unverifiedExtraction: 0,
  conflicted: 0,
  stale: 0,
};

/** One completeness cell — a section resolved against one phase's chain (§3.1). */
export function computeCompleteness(
  definitions: readonly FieldDefinition[],
  values: Record<string, ScopedFieldValue>,
  chain: ScopeChain,
): CompletenessMetrics {
  const byField = indexValuesByField(values);
  const metrics = { ...EMPTY_METRICS };

  for (const definition of definitions) {
    const effective = resolveField(definition, byField.get(definition.id) ?? [], chain);
    if (definition.required) {
      metrics.requiredTotal += 1;
      if (effective.status !== 'empty') metrics.requiredFilled += 1;
    }
    if (effective.value === undefined) continue;
    if (!isApproved(effective.value)) metrics.unapproved += 1;
    if (isUnverifiedExtraction(effective.value)) metrics.unverifiedExtraction += 1;
    if (effective.status === 'conflicted') metrics.conflicted += 1;
    if (effective.status === 'stale') metrics.stale += 1;
  }
  return metrics;
}

/** A field with nothing required-behind-it at nothing to be "complete" — reads as fully done. */
export function completenessPercent(metrics: CompletenessMetrics): number {
  if (metrics.requiredTotal === 0) return 100;
  return Math.round((metrics.requiredFilled / metrics.requiredTotal) * 100);
}

export type MissingField = { definition: FieldDefinition; phaseId: string; phaseName: string };

/** Required-but-empty fields, ordered by phase then section (§3.2). */
export function computeMissingRequiredFields(
  definitions: readonly FieldDefinition[],
  values: Record<string, ScopedFieldValue>,
  phases: readonly PhaseRef[],
  baseChain: Omit<ScopeChain, 'phaseId'>,
): MissingField[] {
  const byField = indexValuesByField(values);
  const orderedPhases = [...phases].sort((a, b) => a.order - b.order);
  const requiredDefs = definitions.filter((d) => d.required);
  const out: MissingField[] = [];

  for (const phase of orderedPhases) {
    const chain: ScopeChain = { ...baseChain, phaseId: phase.id };
    for (const definition of requiredDefs) {
      const effective = resolveField(definition, byField.get(definition.id) ?? [], chain);
      if (effective.status === 'empty') out.push({ definition, phaseId: phase.id, phaseName: phase.name });
    }
  }
  return out;
}

export type SourceBreakdown = Record<ValueSourceKind, number> & { unverifiedExtraction: number };

/** Counts by source kind, with AI-extracted-and-unverified called out (§3.4). */
export function computeSourceBreakdown(values: Record<string, ScopedFieldValue>): SourceBreakdown {
  const counts = Object.fromEntries(VALUE_SOURCE_KINDS.map((kind) => [kind, 0])) as Record<ValueSourceKind, number>;
  let unverifiedExtraction = 0;
  for (const value of Object.values(values)) {
    counts[currentSource(value).kind] += 1;
    if (isUnverifiedExtraction(value)) unverifiedExtraction += 1;
  }
  return { ...counts, unverifiedExtraction };
}

export type ExportBlockers = {
  conflicted: number;
  stale: number;
  unapprovedRequired: number;
  missingRequired: number;
};

/**
 * What currently blocks export (§3.5). `conflicted`/`stale`/`unapprovedRequired`
 * count distinct stored values once each; `missingRequired` counts per
 * (phase, field) since a genuinely-absent value blocks that phase's export
 * independently of any other phase's.
 */
export function computeExportBlockers(
  definitions: Record<string, FieldDefinition>,
  values: Record<string, ScopedFieldValue>,
  missing: readonly MissingField[],
): ExportBlockers {
  let conflicted = 0;
  let stale = 0;
  let unapprovedRequired = 0;
  for (const value of Object.values(values)) {
    const isProblem = value.status === 'conflicted' || value.status === 'stale';
    if (value.status === 'conflicted') conflicted += 1;
    if (value.status === 'stale') stale += 1;
    const definition = definitions[value.fieldId];
    // A conflicted/stale value's actionable fix is resolving that problem, not
    // approving it — counting it toward both would report one broken value as
    // two separate reasons to fix, which is exactly the kind of overstatement
    // this summary exists to avoid (§3.4: "the number a firm cares about").
    if (definition?.required && !isProblem && !isApproved(value)) unapprovedRequired += 1;
  }
  return { conflicted, stale, unapprovedRequired, missingRequired: missing.length };
}

/**
 * A dashboard cell/row becomes this before handing off to the DATA view
 * (AC 5: "every count links to a correctly filtered DATA view"). `label` is
 * shown as a chip in the sheet so the user can see, and clear, what narrowed
 * the list.
 */
export type DataViewFilter = {
  label: string;
  sectionKey?: string;
  status?: ValueStatus;
  sourceKind?: ValueSourceKind;
  fieldId?: string;
  /** The §3.4 headline figure — narrower than `sourceKind: 'ai_extraction'` alone. */
  unverifiedExtractionOnly?: boolean;
};

export function matchesDataViewFilter(
  filter: DataViewFilter | null,
  definition: FieldDefinition,
  effective: EffectiveValue,
): boolean {
  if (filter === null) return true;
  // A "go to field" jump is exact — every other criterion is irrelevant once one is given.
  if (filter.fieldId !== undefined) return definition.id === filter.fieldId;
  if (filter.sectionKey !== undefined && definition.sectionKey !== filter.sectionKey) return false;
  if (filter.status !== undefined && effective.status !== filter.status) return false;
  if (filter.sourceKind !== undefined) {
    if (effective.value === undefined) return false;
    if (currentSource(effective.value).kind !== filter.sourceKind) return false;
  }
  if (filter.unverifiedExtractionOnly === true) {
    if (effective.value === undefined || !isUnverifiedExtraction(effective.value)) return false;
  }
  return true;
}

export function exportBlockerSummary(blockers: ExportBlockers): string {
  const parts: string[] = [];
  if (blockers.missingRequired > 0) {
    parts.push(`${blockers.missingRequired} required field${blockers.missingRequired === 1 ? '' : 's'} empty`);
  }
  if (blockers.conflicted > 0) parts.push(`${blockers.conflicted} conflicted`);
  if (blockers.stale > 0) parts.push(`${blockers.stale} stale`);
  if (blockers.unapprovedRequired > 0) {
    parts.push(`${blockers.unapprovedRequired} required field${blockers.unapprovedRequired === 1 ? '' : 's'} unapproved`);
  }
  return parts.length === 0 ? 'Nothing currently blocks export.' : `${parts.join(', ')}.`;
}
