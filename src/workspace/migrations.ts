import { newId } from './schema';
import { FALLBACK_SECTION_KEY } from './data/sections';
import { DEFAULT_LOCAL_USER, LOCAL_USER_ID } from './data/types';
import type {
  FieldDefinition,
  Organization,
  ScopedFieldValue,
  ValueSource,
} from './data/types';

/**
 * Versioned workspace migrations.
 *
 * Distinct from `migrate.ts`, which converts the *retired Phase 1 node canvas*
 * into a workspace. This module upgrades an already-workspace-shaped blob from
 * one `schemaVersion` to the next. Before this task there was no such runner:
 * the store handled "old canvas → v1" and nothing else.
 *
 * Migrations operate on loosely-typed records rather than the strict schema
 * types, because by definition they read shapes that no longer match the
 * current types. They never throw — a blob that cannot be upgraded falls
 * through to `parseWorkspace`, which recovers rather than leaving the user with
 * a dead application.
 */

export const LATEST_SCHEMA_VERSION = 2;

type LooseRecord = Record<string, unknown>;

export type MigrationResult = {
  state: LooseRecord;
  /** Versions actually reached, in order. */
  applied: number[];
  notes: string[];
};

function isRecord(value: unknown): value is LooseRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/* ------------------------------------------------------------------ */
/* v1 → v2 — Nominal Data layer                                        */
/* ------------------------------------------------------------------ */

/**
 * Splits the flat `NominalDataField` rows into `FieldDefinition` +
 * `ScopedFieldValue`, introduces the organization tier, and backfills
 * provenance.
 *
 * Deliberate choices, per the approved impact report:
 *
 *  - Backfilled values get `status: 'draft'` and a `manual` source. The brief
 *    forbids marking them approved or verified: we do not know that a human
 *    ever checked them, and inventing that would corrupt the audit trail these
 *    statuses exist to provide.
 *  - `enteredByUserId` is the stub local user, flagged as a stub in state.
 *  - Forward-only. The pre-migration blob is archived verbatim by the caller,
 *    which is the same guarantee `legacyArchive` already provides for the
 *    Phase 1 canvas. A backwards transform is only sound while no v2-only data
 *    exists, which stops being true the moment the user does anything.
 */
function migrateV1toV2(input: LooseRecord): { state: LooseRecord; notes: string[] } {
  const notes: string[] = [];
  const state: LooseRecord = { ...input };

  const now = new Date().toISOString();

  /* ---- organization tier ---- */

  const projects = isRecord(state.projects) ? state.projects : {};
  const projectIds = Object.keys(projects);

  const organizationId = `org-${newId()}`;
  const organization: Organization = {
    id: organizationId,
    name: 'My Organization',
    projectIds,
    individualIds: [],
    planIds: [],
  };
  state.organizations = { [organizationId]: organization };
  state.activeOrganizationId = organizationId;

  // Each project now belongs to the organization.
  state.projects = Object.fromEntries(
    projectIds.map((id) => {
      const project = isRecord(projects[id]) ? projects[id] : {};
      return [id, { ...project, organizationId }];
    }),
  );
  notes.push(`Created organization tier with ${projectIds.length} project(s).`);

  /* ---- field definitions + scoped values ---- */

  const legacyFields = isRecord(state.nominalData) ? state.nominalData : {};
  const fieldDefinitions: Record<string, FieldDefinition> = {};
  const fieldValues: Record<string, ScopedFieldValue> = {};

  let order = 0;
  for (const raw of Object.values(legacyFields)) {
    if (!isRecord(raw)) continue;
    const key = asString(raw.key).trim();
    if (key === '') continue;

    const namespace = typeof raw.namespace === 'string' ? raw.namespace : undefined;
    const ruleIds = Array.isArray(raw.ruleIds)
      ? raw.ruleIds.filter((r): r is string => typeof r === 'string')
      : [];

    /**
     * One definition per legacy row, reusing the row's id.
     *
     * Rows with the same key in two projects could in principle collapse into
     * one definition with two scoped values — that is what the new model is
     * for. They deliberately do not: Task B's `NominalDataToken` binds to the
     * row id, so collapsing would orphan every token pointing at the discarded
     * id. Token integrity (spec §13) outranks tidiness in a migration.
     */
    const definition: FieldDefinition = {
      id: asString(raw.id, `field-${newId()}`),
      packId: '',
      key,
      // v1 fields all land in the `project` section (brief §1.3).
      sectionKey: FALLBACK_SECTION_KEY,
      order: asNumber(raw.order, order),
      // v1 values were always strings; nothing more can honestly be claimed.
      valueType: 'text',
      scopeType: 'project',
      required: false,
      namespace,
      ruleIds,
    };
    fieldDefinitions[definition.id] = definition;
    order += 1;

    const source: ValueSource = {
      kind: 'manual',
      enteredByUserId: LOCAL_USER_ID,
      // No per-row timestamp existed in v1; the migration time is the honest
      // answer rather than inventing an earlier one.
      enteredAt: now,
    };

    const value: ScopedFieldValue = {
      id: `val-${definition.id}`,
      fieldId: definition.id,
      scopeType: 'project',
      scopeId: asString(raw.projectId, projectIds[0] ?? ''),
      value: { type: 'text', text: asString(raw.value) },
      // `empty` is reserved for pack-required fields with nothing in them; a v1
      // row that merely held an empty string is still an ordinary draft.
      status: 'draft',
      approval: { state: 'unapproved' },
      sourceHistory: [source],
      createdAt: now,
      updatedAt: now,
    };
    fieldValues[value.id] = value;
  }

  state.fieldDefinitions = fieldDefinitions;
  state.fieldValues = fieldValues;
  notes.push(
    `Split ${Object.keys(legacyFields).length} Nominal Data row(s) into ` +
      `${Object.keys(fieldDefinitions).length} definition(s) and ` +
      `${Object.keys(fieldValues).length} scoped value(s), all draft/unapproved.`,
  );

  // The flat collection is gone; its content is fully represented above and
  // the pre-migration blob is archived by the caller.
  delete state.nominalData;

  /* ---- new collections ---- */

  if (!isRecord(state.individuals)) state.individuals = {};
  if (!isRecord(state.plans)) state.plans = {};
  if (!isRecord(state.assets)) state.assets = {};
  if (!isRecord(state.localUser)) state.localUser = { ...DEFAULT_LOCAL_USER };

  state.schemaVersion = 2;
  return { state, notes };
}

/* ------------------------------------------------------------------ */
/* Runner                                                              */
/* ------------------------------------------------------------------ */

type Migration = {
  from: number;
  to: number;
  run: (state: LooseRecord) => { state: LooseRecord; notes: string[] };
};

const MIGRATIONS: Migration[] = [{ from: 1, to: 2, run: migrateV1toV2 }];

/**
 * Upgrade a persisted blob to `LATEST_SCHEMA_VERSION`.
 *
 * Unknown/newer versions are returned untouched — downgrading is not
 * attempted, because writing a lossy backwards transform would risk silently
 * discarding data written by a newer build.
 */
export function runMigrations(raw: unknown): MigrationResult {
  if (!isRecord(raw)) return { state: {}, applied: [], notes: ['Input was not an object.'] };

  let state: LooseRecord = { ...raw };
  const applied: number[] = [];
  const notes: string[] = [];

  let version = asNumber(state.schemaVersion, 1);
  let guard = 0;

  while (version < LATEST_SCHEMA_VERSION) {
    const migration = MIGRATIONS.find((m) => m.from === version);
    if (!migration) {
      notes.push(`No migration registered from version ${version}; stopping.`);
      break;
    }
    const result = migration.run(state);
    state = result.state;
    notes.push(...result.notes);
    applied.push(migration.to);
    version = migration.to;

    guard += 1;
    if (guard > MIGRATIONS.length + 1) {
      notes.push('Migration guard tripped — aborting to avoid a loop.');
      break;
    }
  }

  return { state, applied, notes };
}

export function needsMigration(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  return asNumber(raw.schemaVersion, 1) < LATEST_SCHEMA_VERSION;
}
