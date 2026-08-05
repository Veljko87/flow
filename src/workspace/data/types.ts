import { z } from 'zod';

/**
 * Nominal Data v2 — the definition/value split.
 *
 * v1 had one flat row (`NominalDataField = { key, value: string, ... }`) with no
 * value type, no scope beyond `projectId`, and no provenance whatsoever. The
 * Nominal Data task requires all three, so the row is split in two:
 *
 *   FieldDefinition   what a field *is*   — pack-supplied, section, type, scope
 *   ScopedFieldValue  what it *holds*     — one per (field, scope), with status,
 *                                           approval, and an append-only source
 *                                           history
 *
 * Task brief §2 is emphatic that status / approval / source are **three
 * independent axes**; they are modelled as three separate members and are never
 * collapsed into a single enum. Every `ScopedFieldValue` carries all three, and
 * `sourceHistory` is non-empty by construction — the schema enforces `.min(1)`,
 * so "no value without a source" (AC 1) is a parse-time guarantee, not a
 * convention.
 *
 * No `any` in this module (CLAUDE.md). Genuinely open payloads are `unknown`.
 */

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

/**
 * v1 had `projectId` only. The task puts individuals and plans at
 * *organization* scope (shared across projects), and values may be overridden
 * per phase or per document, so the scope axis becomes explicit.
 */
export const SCOPE_TYPES = ['organization', 'project', 'phase', 'document'] as const;
export const scopeTypeSchema = z.enum(SCOPE_TYPES);
export type ScopeType = z.infer<typeof scopeTypeSchema>;

/**
 * Least → most specific. A more specific scope overrides a less specific one,
 * which is what makes an `inherited` source meaningful.
 */
export const SCOPE_PRECEDENCE: readonly ScopeType[] = SCOPE_TYPES;

export function scopeRank(scope: ScopeType): number {
  return SCOPE_PRECEDENCE.indexOf(scope);
}

/* ------------------------------------------------------------------ */
/* Field values                                                        */
/* ------------------------------------------------------------------ */

/** URL-bearing value (brief §4.2). Validation of the URL itself is commit 5. */
export const linkValueSchema = z.looseObject({
  url: z.string(),
  label: z.string().optional(),
  fetchedTitle: z.string().optional(),
  lastCheckedAt: z.string().optional(),
  status: z.enum(['ok', 'unreachable', 'unchecked']).optional(),
});
export type LinkValue = z.infer<typeof linkValueSchema>;

/**
 * Image value (brief §4.1). Holds only an `assetId` — bytes live in the asset
 * store, never inline in the workspace blob. The retired canvas `ImageAsset`
 * kept base64 in application state, which localStorage cannot carry.
 */
export const imageValueSchema = z.looseObject({
  assetId: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  width: z.number(),
  height: z.number(),
  altText: z.string().optional(),
  caption: z.string().optional(),
});
export type ImageValue = z.infer<typeof imageValueSchema>;

export const FIELD_VALUE_TYPES = ['text', 'number', 'date', 'image', 'link', 'reference'] as const;
export const fieldValueTypeSchema = z.enum(FIELD_VALUE_TYPES);
export type FieldValueType = z.infer<typeof fieldValueTypeSchema>;

/**
 * A discriminated union rather than a bare string, so adding `image`/`link`
 * cannot silently degrade into "stringify it and hope". `reference` points at
 * an `Individual` or `Plan` by id (brief §1.1 role assignments).
 */
export const fieldValueSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('number'), number: z.number() }),
  /** ISO date, date-only precision. */
  z.object({ type: z.literal('date'), date: z.string() }),
  z.object({ type: z.literal('image'), image: imageValueSchema }),
  z.object({ type: z.literal('link'), link: linkValueSchema }),
  z.object({
    type: z.literal('reference'),
    /** Which collection the id points into. */
    refKind: z.enum(['individual', 'plan']),
    refId: z.string(),
  }),
]);
export type FieldValue = z.infer<typeof fieldValueSchema>;

/** Plain-text rendering of any value type, for list rows and search. */
export function fieldValueToText(value: FieldValue): string {
  switch (value.type) {
    case 'text':
      return value.text;
    case 'number':
      return String(value.number);
    case 'date':
      return value.date;
    case 'image':
      return value.image.fileName;
    case 'link':
      return value.link.label ?? value.link.fetchedTitle ?? value.link.url;
    case 'reference':
      return value.refId;
  }
}

/** True when a value holds nothing a reader would call content. */
export function isEmptyValue(value: FieldValue): boolean {
  if (value.type === 'text') return value.text.trim() === '';
  if (value.type === 'link') return value.link.url.trim() === '';
  if (value.type === 'date') return value.date.trim() === '';
  return false;
}

/* ------------------------------------------------------------------ */
/* Axis 1 — status                                                     */
/* ------------------------------------------------------------------ */

export const VALUE_STATUSES = [
  'empty',
  'draft',
  'needs_review',
  'verified',
  'conflicted',
  'stale',
] as const;
export const valueStatusSchema = z.enum(VALUE_STATUSES);
export type ValueStatus = z.infer<typeof valueStatusSchema>;

/* ------------------------------------------------------------------ */
/* Axis 2 — approval                                                   */
/* ------------------------------------------------------------------ */

export const approvalSchema = z.looseObject({
  state: z.enum(['unapproved', 'approved']),
  approvedByUserId: z.string().optional(),
  approvedAt: z.string().optional(),
  note: z.string().optional(),
});
export type Approval = z.infer<typeof approvalSchema>;

export const UNAPPROVED: Approval = { state: 'unapproved' };

/* ------------------------------------------------------------------ */
/* Axis 3 — source                                                     */
/* ------------------------------------------------------------------ */

export const valueSourceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('manual'),
    enteredByUserId: z.string(),
    enteredAt: z.string(),
    /** Set when this entry records a human confirming an earlier extraction. */
    verification: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('ai_extraction'),
    documentAssetId: z.string(),
    documentName: z.string(),
    pageNumber: z.number().optional(),
    /** Anchor / bbox / selector, when the extractor can supply one. */
    locator: z.string().optional(),
    /** Verbatim source text — required, so a claim can always be checked. */
    rawSnippet: z.string(),
    model: z.string(),
    confidence: z.number().optional(),
    extractedAt: z.string(),
    /**
     * Content hash of the asset at extraction time. A re-upload that changes
     * the hash is what flips dependent values to `stale` (AC 4).
     */
    assetRevision: z.string().optional(),
  }),
  z.object({
    kind: z.literal('inherited'),
    fromScopeType: scopeTypeSchema,
    fromScopeId: z.string(),
  }),
  z.object({
    kind: z.literal('computed'),
    ruleId: z.string(),
    formula: z.string(),
    inputFieldIds: z.array(z.string()),
  }),
  z.object({
    kind: z.literal('imported'),
    packId: z.string(),
    packVersion: z.string(),
  }),
  z.object({
    kind: z.literal('dynamic'),
    expression: z.string(),
    resolvedAt: z.string().optional(),
  }),
]);
export type ValueSource = z.infer<typeof valueSourceSchema>;
export type ValueSourceKind = ValueSource['kind'];

export const VALUE_SOURCE_KINDS: readonly ValueSourceKind[] = [
  'manual',
  'ai_extraction',
  'inherited',
  'computed',
  'imported',
  'dynamic',
] as const;

/* ------------------------------------------------------------------ */
/* Field definition                                                    */
/* ------------------------------------------------------------------ */

export const fieldDefinitionSchema = z.looseObject({
  /**
   * Stable id. Document tokens bind to this, never to `key` — renaming a key
   * must not orphan a token (spec §13). The v1→v2 migration deliberately
   * reuses each legacy row's id here for exactly that reason.
   */
  id: z.string(),
  /** Pack that supplied this definition; empty for user-created fields. */
  packId: z.string(),
  /** Machine key used by `{{key}}` / `{{NAMESPACE:key}}` resolution. */
  key: z.string(),
  /**
   * Label lookup key resolved through the pack's label file. Absent → the UI
   * falls back to `key`. This is what makes AC 9 hold: changing a pack label
   * changes the UI with no code change.
   */
  labelKey: z.string().optional(),
  sectionKey: z.string(),
  order: z.number(),
  valueType: fieldValueTypeSchema,
  /** Scope at which this field is authored. */
  scopeType: scopeTypeSchema,
  required: z.boolean(),
  namespace: z.string().optional(),
  description: z.string().optional(),
  ruleIds: z.array(z.string()),
  /** Brief §3.3: a `date` field may declare itself a deadline. */
  isDeadline: z.boolean().optional(),
  /** Pack-defined kind (e.g. licence expiry, permit validity). */
  deadlineKind: z.string().optional(),
});
export type FieldDefinition = z.infer<typeof fieldDefinitionSchema>;

/* ------------------------------------------------------------------ */
/* Scoped value                                                        */
/* ------------------------------------------------------------------ */

export const scopedFieldValueSchema = z.looseObject({
  id: z.string(),
  fieldId: z.string(),
  scopeType: scopeTypeSchema,
  /** Id of the organization / project / phase / document this value belongs to. */
  scopeId: z.string(),
  value: fieldValueSchema,
  status: valueStatusSchema,
  approval: approvalSchema,
  /**
   * Append-only (brief §2). A value that was AI-extracted and later corrected
   * by hand keeps both entries, in order; the last entry is the current source.
   */
  sourceHistory: z.array(valueSourceSchema).min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ScopedFieldValue = z.infer<typeof scopedFieldValueSchema>;

/**
 * Raised where a `ScopedFieldValue` reaches code with an empty `sourceHistory`
 * — the schema's `.min(1)` should make this unreachable for anything that came
 * through `scopedFieldValueSchema.parse`, so seeing it means a value was
 * constructed by hand (a test fixture, a bypassed parse) rather than that the
 * field is legitimately unsourced.
 */
export class EmptySourceHistoryError extends Error {
  constructor(valueId: string) {
    super(`ScopedFieldValue ${valueId} has an empty sourceHistory; every value must carry a source (AC 1).`);
    this.name = 'EmptySourceHistoryError';
  }
}

/** The source in force right now — the newest history entry. */
export function currentSource(value: ScopedFieldValue): ValueSource {
  const latest = value.sourceHistory[value.sourceHistory.length - 1];
  if (latest === undefined) throw new EmptySourceHistoryError(value.id);
  return latest;
}

/** The first extraction record, if this value ever came from a document. */
export function originalExtraction(
  value: ScopedFieldValue,
): Extract<ValueSource, { kind: 'ai_extraction' }> | undefined {
  return value.sourceHistory.find(
    (s): s is Extract<ValueSource, { kind: 'ai_extraction' }> => s.kind === 'ai_extraction',
  );
}

/* ------------------------------------------------------------------ */
/* Entities: individuals, plans                                        */
/* ------------------------------------------------------------------ */

export const individualSchema = z.looseObject({
  id: z.string(),
  /** Organization scope — individuals are shared across projects (§1.1). */
  organizationId: z.string(),
  fullName: z.string(),
  professionalTitle: z.string(),
  licenceNumber: z.string(),
  licenceType: z.string(),
  /** ISO date; surfaces as a deadline (§3.3, AC 6). */
  licenceValidUntil: z.string().optional(),
  stampImageAssetId: z.string().optional(),
  signatureImageAssetId: z.string().optional(),
  contact: z
    .looseObject({ email: z.string().optional(), phone: z.string().optional() })
    .optional(),
});
export type Individual = z.infer<typeof individualSchema>;

/**
 * A plan parameter carries its own provenance, because parameters are typically
 * AI-extracted from the plan document (§1.2) and must be individually checkable.
 */
export const parameterValueSchema = z.looseObject({
  /** Pack-defined key — never hard-coded in core (§1.2). */
  key: z.string(),
  value: fieldValueSchema,
  status: valueStatusSchema,
  approval: approvalSchema,
  sourceHistory: z.array(valueSourceSchema).min(1),
});
export type ParameterValue = z.infer<typeof parameterValueSchema>;

export const planSchema = z.looseObject({
  id: z.string(),
  organizationId: z.string(),
  name: z.string(),
  officialGazetteCitation: z.string(),
  sourceLink: linkValueSchema.optional(),
  documentAssetId: z.string().optional(),
  parameters: z.record(z.string(), parameterValueSchema),
});
export type Plan = z.infer<typeof planSchema>;

/* ------------------------------------------------------------------ */
/* Assets                                                              */
/* ------------------------------------------------------------------ */

/**
 * Asset *metadata* only. Bytes live outside the workspace blob (IndexedDB —
 * see the impact report §9.2); localStorage is ~5 MB and cannot hold originals.
 */
export const assetSchema = z.looseObject({
  id: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  byteSize: z.number(),
  width: z.number().optional(),
  height: z.number().optional(),
  /**
   * Content hash. `ai_extraction` sources record the hash they read; a
   * re-upload with a different hash is how "source document replaced" becomes
   * detectable rather than assumed (AC 4).
   */
  contentHash: z.string(),
  /** Bumped on every replace, so history reads chronologically. */
  revision: z.number(),
  uploadedAt: z.string(),
  uploadedByUserId: z.string(),
});
export type Asset = z.infer<typeof assetSchema>;

/* ------------------------------------------------------------------ */
/* Organization                                                        */
/* ------------------------------------------------------------------ */

export const organizationSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  projectIds: z.array(z.string()),
  individualIds: z.array(z.string()),
  planIds: z.array(z.string()),
});
export type Organization = z.infer<typeof organizationSchema>;

/* ------------------------------------------------------------------ */
/* User                                                                */
/* ------------------------------------------------------------------ */

/**
 * There is no authentication in this application (impact report §9.3). The
 * audit trail still needs an actor, so it records a stub and says so — an
 * honest placeholder beats a fabricated identity in an approval record.
 */
export const localUserSchema = z.looseObject({
  id: z.string(),
  displayName: z.string(),
  /** True while no real identity backs this user. Never hidden from the UI. */
  isStub: z.boolean(),
});
export type LocalUser = z.infer<typeof localUserSchema>;

export const LOCAL_USER_ID = 'local-user';
export const DEFAULT_LOCAL_USER: LocalUser = {
  id: LOCAL_USER_ID,
  displayName: 'Local user',
  isStub: true,
};
