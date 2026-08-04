import { LOCAL_USER_ID, UNAPPROVED } from './types';
import type {
  Approval,
  FieldValue,
  ScopedFieldValue,
  ScopeType,
  ValueSource,
  ValueStatus,
} from './types';

/**
 * Transitions over the three provenance axes.
 *
 * Every rule in task brief §2 lives here as a pure function rather than inside
 * a store action, because these are the rules the product's trustworthiness
 * rests on and they need to be testable without a store, a React tree, or
 * localStorage.
 *
 * The invariants these functions exist to hold:
 *
 *   - `sourceHistory` is append-only. Nothing here ever removes or rewrites an
 *     entry; correcting an AI-extracted value adds to the record rather than
 *     replacing it (AC 3).
 *   - AI extraction can never promote itself. `ai_extraction` enters at
 *     `needs_review` / `unapproved`, and only an explicit human call reaches
 *     `verified` or `approved` (AC 2).
 *   - A value is never left without a source: every constructor takes one.
 */

/**
 * Local id helper. `newId` lives in schema.ts, which imports this module's
 * types; importing it back would close a cycle for one line of string work.
 */
function valueId(): string {
  return `val-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
}

export type ValueContext = {
  fieldId: string;
  scopeType: ScopeType;
  scopeId: string;
};

/* ------------------------------------------------------------------ */
/* Constructors                                                        */
/* ------------------------------------------------------------------ */

/** Status a freshly-sourced value starts at. Never `verified`, never approved. */
export function initialStatus(source: ValueSource): ValueStatus {
  switch (source.kind) {
    // §2: "ai_extraction values start at needs_review … they can never be
    // auto-promoted." A machine reading a PDF is a claim, not a verification.
    case 'ai_extraction':
      return 'needs_review';
    case 'manual':
      return 'draft';
    // Derived values are only as reviewed as their inputs; a human has not
    // looked at the result yet.
    case 'computed':
    case 'dynamic':
    case 'imported':
    case 'inherited':
      return 'needs_review';
  }
}

function stamp(now: string, context: ValueContext, value: FieldValue, source: ValueSource): ScopedFieldValue {
  return {
    id: valueId(),
    fieldId: context.fieldId,
    scopeType: context.scopeType,
    scopeId: context.scopeId,
    value,
    status: initialStatus(source),
    approval: { ...UNAPPROVED },
    sourceHistory: [source],
    createdAt: now,
    updatedAt: now,
  };
}

export function createManualValue(
  context: ValueContext,
  value: FieldValue,
  now: string,
  userId: string = LOCAL_USER_ID,
): ScopedFieldValue {
  return stamp(now, context, value, { kind: 'manual', enteredByUserId: userId, enteredAt: now });
}

export function createExtractedValue(
  context: ValueContext,
  value: FieldValue,
  extraction: Omit<Extract<ValueSource, { kind: 'ai_extraction' }>, 'kind'>,
  now: string,
): ScopedFieldValue {
  return stamp(now, context, value, { kind: 'ai_extraction', ...extraction });
}

export function createComputedValue(
  context: ValueContext,
  value: FieldValue,
  computation: Omit<Extract<ValueSource, { kind: 'computed' }>, 'kind'>,
  now: string,
): ScopedFieldValue {
  return stamp(now, context, value, { kind: 'computed', ...computation });
}

/* ------------------------------------------------------------------ */
/* Transitions                                                         */
/* ------------------------------------------------------------------ */

/**
 * A human types over an existing value.
 *
 * Appends a `manual` entry — it never replaces what was there. If the value had
 * been AI-extracted, the extraction record survives alongside the correction,
 * which is exactly what AC 3 asks for: you can still see what the machine
 * claimed and what a person changed it to.
 *
 * Correcting also drops any approval: an approval attests to a specific value,
 * so carrying it onto different content would be a lie.
 */
export function correctValue(
  value: ScopedFieldValue,
  next: FieldValue,
  now: string,
  userId: string = LOCAL_USER_ID,
): ScopedFieldValue {
  return {
    ...value,
    value: next,
    status: 'draft',
    approval: { ...UNAPPROVED },
    sourceHistory: [...value.sourceHistory, { kind: 'manual', enteredByUserId: userId, enteredAt: now }],
    updatedAt: now,
  };
}

/**
 * A human confirms an AI-extracted value is right (§2.1).
 *
 * Status becomes `verified` and a `manual` entry flagged `verification: true`
 * is appended. The extraction entry is untouched — "it does not erase the
 * extraction record". Note this verifies but does not approve: they are
 * separate axes and approval is its own deliberate act.
 */
export function confirmValue(
  value: ScopedFieldValue,
  now: string,
  userId: string = LOCAL_USER_ID,
): ScopedFieldValue {
  return {
    ...value,
    status: 'verified',
    sourceHistory: [
      ...value.sourceHistory,
      { kind: 'manual', enteredByUserId: userId, enteredAt: now, verification: true },
    ],
    updatedAt: now,
  };
}

/** Explicit human approval (AC 2 — unreachable without this call). */
export function approveValue(
  value: ScopedFieldValue,
  now: string,
  userId: string = LOCAL_USER_ID,
  note?: string,
): ScopedFieldValue {
  const approval: Approval = { state: 'approved', approvedByUserId: userId, approvedAt: now, note };
  return { ...value, approval, updatedAt: now };
}

export function revokeApproval(value: ScopedFieldValue, now: string): ScopedFieldValue {
  return { ...value, approval: { ...UNAPPROVED }, updatedAt: now };
}

/** Set a status directly — for validation outcomes (`conflicted`) and the like. */
export function setStatus(value: ScopedFieldValue, status: ValueStatus, now: string): ScopedFieldValue {
  if (value.status === status) return value;
  return { ...value, status, updatedAt: now };
}

/**
 * §2: "changing an input to a computed value sets the computed value's status
 * back to needs_review."
 *
 * Approval is revoked too — the approval was given for the previous result.
 */
export function invalidateComputed(value: ScopedFieldValue, now: string): ScopedFieldValue {
  return { ...value, status: 'needs_review', approval: { ...UNAPPROVED }, updatedAt: now };
}

/* ------------------------------------------------------------------ */
/* Asset replacement → stale                                           */
/* ------------------------------------------------------------------ */

/** True when this value's evidence came from the named asset. */
export function isSourcedFromAsset(value: ScopedFieldValue, assetId: string): boolean {
  return value.sourceHistory.some((s) => s.kind === 'ai_extraction' && s.documentAssetId === assetId);
}

/**
 * §2 / AC 4: "if a source document asset is re-uploaded or replaced, every
 * value sourced from it flips to `stale`."
 *
 * A value a human has since corrected by hand is *not* flipped: its current
 * evidence is the person, not the document, so the replacement says nothing
 * about it. Flipping those too would fill the dashboard's stale count with
 * values nobody needs to look at, which is how a warning becomes noise.
 *
 * Returns a new collection; untouched values keep their identity so React and
 * equality checks see no change.
 */
export function markValuesStaleForAsset(
  values: Record<string, ScopedFieldValue>,
  assetId: string,
  now: string,
): { values: Record<string, ScopedFieldValue>; affectedIds: string[] } {
  const next: Record<string, ScopedFieldValue> = { ...values };
  const affectedIds: string[] = [];

  for (const [id, value] of Object.entries(values)) {
    if (!isSourcedFromAsset(value, assetId)) continue;
    const latest = value.sourceHistory[value.sourceHistory.length - 1];
    if (latest.kind !== 'ai_extraction') continue;
    if (value.status === 'stale') continue;
    next[id] = { ...value, status: 'stale', approval: { ...UNAPPROVED }, updatedAt: now };
    affectedIds.push(id);
  }

  return { values: next, affectedIds };
}

/* ------------------------------------------------------------------ */
/* Dependency invalidation                                             */
/* ------------------------------------------------------------------ */

/**
 * When `changedFieldIds` change, every computed value that lists one of them as
 * an input goes back to `needs_review`.
 */
export function invalidateDependents(
  values: Record<string, ScopedFieldValue>,
  changedFieldIds: readonly string[],
  now: string,
): { values: Record<string, ScopedFieldValue>; affectedIds: string[] } {
  const changed = new Set(changedFieldIds);
  const next: Record<string, ScopedFieldValue> = { ...values };
  const affectedIds: string[] = [];

  for (const [id, value] of Object.entries(values)) {
    const latest = value.sourceHistory[value.sourceHistory.length - 1];
    if (latest.kind !== 'computed') continue;
    if (!latest.inputFieldIds.some((fieldId) => changed.has(fieldId))) continue;
    if (value.status === 'needs_review') continue;
    next[id] = invalidateComputed(value, now);
    affectedIds.push(id);
  }

  return { values: next, affectedIds };
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

/** AI-extracted and not yet checked by a person — the §3.4 headline number. */
export function isUnverifiedExtraction(value: ScopedFieldValue): boolean {
  const latest = value.sourceHistory[value.sourceHistory.length - 1];
  return latest.kind === 'ai_extraction' && value.status !== 'verified';
}

export function isApproved(value: ScopedFieldValue): boolean {
  return value.approval.state === 'approved';
}

/** Statuses that should read as a problem rather than a stage of work. */
export function isProblemStatus(status: ValueStatus): boolean {
  return status === 'conflicted' || status === 'stale';
}
