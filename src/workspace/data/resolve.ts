import { currentSource, fieldValueToText, SCOPE_PRECEDENCE } from './types';
import type {
  FieldDefinition,
  ScopedFieldValue,
  ScopeType,
  ValueSource,
  ValueStatus,
} from './types';
import type { ResolveSource } from '../../engine/template';

/**
 * Effective-value resolution across the scope chain, and the bridge into the
 * placeholder resolver.
 *
 * v1 had one value per field, so "what does this field hold" was a lookup. v2
 * has one value per (field, scope), so it is a *search* down a chain:
 *
 *   organization → project → phase → document
 *
 * with the most specific scope winning. This is the same merge-priority idea
 * the Phase 1 template resolver already applied to Data nodes, now expressed
 * over scopes instead of over graph edges.
 *
 * Every resolution reports where it landed, because the product's whole claim
 * is that a user can see whether a value was authored here or inherited from a
 * broader scope — a value with no visible origin is exactly what this task
 * exists to eliminate.
 */

/** The scope chain a document sits in, least → most specific. */
export type ScopeChain = {
  organizationId?: string;
  projectId?: string;
  phaseId?: string;
  documentId?: string;
};

export type EffectiveValue = {
  definition: FieldDefinition;
  /** Undefined when no scope in the chain holds a value for this field. */
  value?: ScopedFieldValue;
  /** Scope the winning value was authored at. */
  scopeType?: ScopeType;
  scopeId?: string;
  /** True when the value came from a broader scope than the one asked about. */
  inherited: boolean;
  /** Effective status: `empty` when a required field has nothing behind it. */
  status: ValueStatus;
  source?: ValueSource;
  /** Plain text for list rows, search, and placeholder substitution. */
  text: string;
};

/** Which id in the chain a given scope type resolves to, if any. */
export function scopeIdFor(chain: ScopeChain, scope: ScopeType): string | undefined {
  switch (scope) {
    case 'organization':
      return chain.organizationId;
    case 'project':
      return chain.projectId;
    case 'phase':
      return chain.phaseId;
    case 'document':
      return chain.documentId;
  }
}

/** The chain's most specific populated scope — what "here" means for inheritance. */
export function narrowestScope(chain: ScopeChain): ScopeType | undefined {
  let found: ScopeType | undefined;
  for (const scope of SCOPE_PRECEDENCE) {
    if (scopeIdFor(chain, scope) !== undefined) found = scope;
  }
  return found;
}

/** Index values by field for repeated lookups; O(n) once instead of per field. */
export function indexValuesByField(
  values: Record<string, ScopedFieldValue>,
): Map<string, ScopedFieldValue[]> {
  const byField = new Map<string, ScopedFieldValue[]>();
  for (const value of Object.values(values)) {
    const list = byField.get(value.fieldId);
    if (list) list.push(value);
    else byField.set(value.fieldId, [value]);
  }
  return byField;
}

/**
 * Resolve one field against a scope chain.
 *
 * Walks least → most specific and keeps the last match, so a document-scoped
 * override beats a project value, which beats an organization value.
 */
export function resolveField(
  definition: FieldDefinition,
  candidates: readonly ScopedFieldValue[],
  chain: ScopeChain,
): EffectiveValue {
  let winner: ScopedFieldValue | undefined;

  for (const scope of SCOPE_PRECEDENCE) {
    const scopeId = scopeIdFor(chain, scope);
    if (scopeId === undefined) continue;
    const match = candidates.find((v) => v.scopeType === scope && v.scopeId === scopeId);
    if (match) winner = match;
  }

  if (!winner) {
    return {
      definition,
      inherited: false,
      // A required field with nothing behind it is `empty` — the one status the
      // dashboard counts as missing rather than as work in progress.
      status: definition.required ? 'empty' : 'draft',
      text: '',
    };
  }

  const here = narrowestScope(chain);
  return {
    definition,
    value: winner,
    scopeType: winner.scopeType,
    scopeId: winner.scopeId,
    inherited: here !== undefined && winner.scopeType !== here,
    status: winner.status,
    source: currentSource(winner),
    text: fieldValueToText(winner.value),
  };
}

/** Resolve every definition against a chain, in section then field order. */
export function resolveAllFields(
  definitions: Record<string, FieldDefinition>,
  values: Record<string, ScopedFieldValue>,
  chain: ScopeChain,
): EffectiveValue[] {
  const byField = indexValuesByField(values);
  return Object.values(definitions)
    .sort((a, b) => (a.sectionKey === b.sectionKey ? a.order - b.order : a.sectionKey.localeCompare(b.sectionKey)))
    .map((definition) => resolveField(definition, byField.get(definition.id) ?? [], chain));
}

/**
 * Why a value looks the way it does, for the §2.1 source popover and for the
 * inheritance path the product doc asks the Document node to show.
 */
export type ResolutionTrace = {
  fieldId: string;
  /** Every scope in the chain that holds a value, least → most specific. */
  candidates: { scopeType: ScopeType; scopeId: string; valueId: string; text: string }[];
  /** Index into `candidates` of the one that won; -1 when nothing matched. */
  winnerIndex: number;
};

export function traceField(
  definition: FieldDefinition,
  candidates: readonly ScopedFieldValue[],
  chain: ScopeChain,
): ResolutionTrace {
  const found: ResolutionTrace['candidates'] = [];

  for (const scope of SCOPE_PRECEDENCE) {
    const scopeId = scopeIdFor(chain, scope);
    if (scopeId === undefined) continue;
    const match = candidates.find((v) => v.scopeType === scope && v.scopeId === scopeId);
    if (match) {
      found.push({
        scopeType: scope,
        scopeId,
        valueId: match.id,
        text: fieldValueToText(match.value),
      });
    }
  }

  // Most specific wins, and it is always the last one collected.
  return { fieldId: definition.id, candidates: found, winnerIndex: found.length - 1 };
}

/* ------------------------------------------------------------------ */
/* Bridge into the placeholder resolver                                */
/* ------------------------------------------------------------------ */

/**
 * Convert resolved fields into the `ResolveSource[]` the Phase 1 template
 * resolver already consumes.
 *
 * Deliberately a bridge rather than a rewrite. The resolver's semantics —
 * multi-pass nesting, `{{NAMESPACE:key}}`, `[NOT FOUND]` chips, image and
 * table placeholders — are ported from a production system and covered by
 * tests; re-deriving them against the new model would risk all of that to gain
 * nothing. What changes is only where the entries come from.
 *
 * Fields are grouped by namespace so `{{МЕТА:Град}}` still pins one source,
 * and un-namespaced fields land in a default source that `{{Град}}` resolves
 * against.
 */
export function toResolveSources(
  effective: readonly EffectiveValue[],
  defaultLabel = 'Nominal Data',
): ResolveSource[] {
  const byNamespace = new Map<string, Record<string, string>>();
  const unnamespaced: Record<string, string> = {};

  for (const item of effective) {
    // An unresolved field must not be published as an empty string: leaving it
    // out lets the resolver render its `[NOT FOUND]` chip, which is the whole
    // point of that mechanism (spec: never render a placeholder as empty).
    if (item.value === undefined) continue;

    const namespace = item.definition.namespace;
    if (namespace === undefined || namespace.trim() === '') {
      unnamespaced[item.definition.key] = item.text;
      continue;
    }
    const entries = byNamespace.get(namespace) ?? {};
    entries[item.definition.key] = item.text;
    byNamespace.set(namespace, entries);
  }

  const sources: ResolveSource[] = [];
  // Namespaced sources first; the un-namespaced source is listed last so that
  // under the resolver's "later wins" merge order a bare `{{key}}` prefers a
  // field authored without a namespace.
  for (const [namespace, entries] of byNamespace) {
    sources.push({ namespace, label: namespace, entries });
  }
  if (Object.keys(unnamespaced).length > 0) {
    sources.push({ label: defaultLabel, entries: unnamespaced });
  }
  return sources;
}

/**
 * Map every placeholder-visible key to the status and origin of the value
 * behind it, so a preview can badge a rendered value as inherited, unverified,
 * or stale without re-resolving anything.
 */
export function buildValueProvenance(
  effective: readonly EffectiveValue[],
): Record<string, { status: ValueStatus; sourceKind: ValueSource['kind']; inherited: boolean }> {
  const out: Record<string, { status: ValueStatus; sourceKind: ValueSource['kind']; inherited: boolean }> = {};
  for (const item of effective) {
    if (item.source === undefined) continue;
    const namespace = item.definition.namespace;
    const ref =
      namespace === undefined || namespace.trim() === ''
        ? item.definition.key
        : `${namespace}:${item.definition.key}`;
    out[ref] = { status: item.status, sourceKind: item.source.kind, inherited: item.inherited };
  }
  return out;
}
