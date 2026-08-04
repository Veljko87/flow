/**
 * Nominal Data v2 — schema, v1 → v2 migration, and pack-supplied labels.
 *
 * The migration is the risky half of this commit: it rewrites the shape of
 * every existing user's saved data. These tests are written around the two
 * guarantees the task brief is explicit about — no value without a source
 * (AC 1), and nothing silently promoted to approved or verified (§5) — plus
 * AC 9, that section labels come from the pack rather than from core code.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyWorkspace, workspaceStateSchema, WORKSPACE_SCHEMA_VERSION } from './schema';
import {
  currentSource,
  fieldValueToText,
  scopedFieldValueSchema,
  SCOPE_PRECEDENCE,
  scopeRank,
} from './data/types';
import {
  clearPackData,
  fieldLabel,
  getSections,
  registerPackData,
  resolveLabel,
  sectionLabel,
} from './data/sections';
import type { FieldDefinition } from './data/types';
import { LATEST_SCHEMA_VERSION, needsMigration, runMigrations } from './migrations';
import serbianAecData from '../function-packs/serbian-aec/data';

/* ------------------------------------------------------------------ */
/* Value model                                                         */
/* ------------------------------------------------------------------ */

const manualSource = { kind: 'manual' as const, enteredByUserId: 'u1', enteredAt: '2026-01-01T00:00:00Z' };

const baseValue = {
  id: 'v1',
  fieldId: 'f1',
  scopeType: 'project' as const,
  scopeId: 'p1',
  value: { type: 'text' as const, text: 'Београд' },
  status: 'draft' as const,
  approval: { state: 'unapproved' as const },
  sourceHistory: [manualSource],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('scoped value model', () => {
  it('refuses a value with an empty source history (AC 1 is a parse-time guarantee)', () => {
    expect(scopedFieldValueSchema.safeParse(baseValue).success).toBe(true);
    expect(scopedFieldValueSchema.safeParse({ ...baseValue, sourceHistory: [] }).success).toBe(false);
  });

  it('keeps status, approval, and source as three independent axes', () => {
    // An AI-extracted value that a human verified is verified-but-unapproved:
    // collapsing the axes into one enum could not express this.
    const parsed = scopedFieldValueSchema.parse({
      ...baseValue,
      status: 'verified',
      approval: { state: 'unapproved' },
      sourceHistory: [
        {
          kind: 'ai_extraction',
          documentAssetId: 'a1',
          documentName: 'plan.pdf',
          rawSnippet: 'Београд',
          model: 'claude-sonnet-5',
          extractedAt: '2026-01-01T00:00:00Z',
        },
        manualSource,
      ],
    });
    expect(parsed.status).toBe('verified');
    expect(parsed.approval.state).toBe('unapproved');
    // Append-only: the extraction record survives the correction (AC 3).
    expect(parsed.sourceHistory).toHaveLength(2);
    expect(parsed.sourceHistory[0].kind).toBe('ai_extraction');
    expect(currentSource(parsed).kind).toBe('manual');
  });

  it('renders every value type as text without stringifying an object', () => {
    expect(fieldValueToText({ type: 'text', text: 'x' })).toBe('x');
    expect(fieldValueToText({ type: 'number', number: 12.5 })).toBe('12.5');
    expect(fieldValueToText({ type: 'date', date: '2026-08-04' })).toBe('2026-08-04');
    expect(
      fieldValueToText({
        type: 'image',
        image: { assetId: 'a', fileName: 'stamp.png', mimeType: 'image/png', width: 10, height: 10 },
      }),
    ).toBe('stamp.png');
    // Link falls back label → fetchedTitle → url.
    expect(fieldValueToText({ type: 'link', link: { url: 'https://x.rs' } })).toBe('https://x.rs');
    expect(fieldValueToText({ type: 'link', link: { url: 'https://x.rs', label: 'Гласник' } })).toBe('Гласник');
  });

  it('orders scopes least- to most-specific', () => {
    expect(SCOPE_PRECEDENCE).toEqual(['organization', 'project', 'phase', 'document']);
    expect(scopeRank('document')).toBeGreaterThan(scopeRank('project'));
  });
});

/* ------------------------------------------------------------------ */
/* Pack-supplied sections and labels (AC 9)                            */
/* ------------------------------------------------------------------ */

describe('pack section registry', () => {
  beforeEach(() => {
    clearPackData();
    registerPackData(serbianAecData);
  });

  it('takes the three sections and their Serbian labels from the pack', () => {
    expect(getSections().map((s) => s.key)).toEqual(['individuals', 'plans', 'project']);
    expect(sectionLabel('individuals')).toBe('Лица');
    expect(sectionLabel('plans')).toBe('Планови');
    expect(sectionLabel('project')).toBe('Пројекат');
  });

  it('changes the UI label when only the pack label file changes (AC 9)', () => {
    // Same core code, a pack whose label file says something else.
    clearPackData();
    registerPackData({
      ...serbianAecData,
      labels: { ...serbianAecData.labels, sr: { ...serbianAecData.labels.sr, 'section.individuals': 'Учесници' } },
    });
    expect(sectionLabel('individuals')).toBe('Учесници');
  });

  it('falls back locale → pack default → raw key rather than rendering blank', () => {
    expect(resolveLabel('section.plans', 'en')).toBe('Plans');
    // No `de` labels: falls through to the pack's default locale.
    expect(resolveLabel('section.plans', 'de')).toBe('Планови');
    // Unknown key: the key itself, so a missing translation stays visible.
    expect(resolveLabel('section.nonexistent')).toBe('section.nonexistent');
  });

  it('labels a field by its pack label key, or by its raw key when it has none', () => {
    const base: FieldDefinition = {
      id: 'f1',
      packId: 'serbian-aec',
      key: 'Град',
      sectionKey: 'project',
      order: 0,
      valueType: 'text',
      scopeType: 'project',
      required: false,
      ruleIds: [],
    };
    expect(fieldLabel(base)).toBe('Град');
    expect(fieldLabel({ ...base, labelKey: 'section.project' })).toBe('Пројекат');
  });
});

/* ------------------------------------------------------------------ */
/* v1 → v2 migration                                                   */
/* ------------------------------------------------------------------ */

/** A minimal but realistic persisted v1 blob. */
function v1Workspace(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    projects: {
      p1: {
        id: 'p1',
        name: 'Пројекат',
        aiInstructions: '',
        aiInstructionsEnabled: false,
        globalKnowledgeSourceIds: [],
        phaseIds: ['ph1'],
        activePhaseId: 'ph1',
        activeDocumentId: 'doc1',
      },
    },
    phases: { ph1: { id: 'ph1', projectId: 'p1', name: 'ИДР', documentIds: ['doc1'], order: 0 } },
    documents: {
      doc1: {
        id: 'doc1',
        phaseId: 'ph1',
        name: 'Главна свеска',
        editorContent: null,
        topicIds: [],
        settings: {
          pageSize: 'A4',
          orientation: 'portrait',
          margins: { top: 25, right: 20, bottom: 25, left: 25 },
          zoom: 1,
          fontFamily: 'Arial',
          fontSize: 11,
          showNonPrintingCharacters: false,
          pageNumbering: false,
        },
        order: 0,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    },
    nominalData: {
      'field-a': {
        id: 'field-a',
        projectId: 'p1',
        key: 'Инвеститор',
        value: 'Градитељ д.о.о.',
        namespace: 'МЕТА',
        order: 0,
        ruleIds: ['r1'],
      },
      'field-b': { id: 'field-b', projectId: 'p1', key: 'Град', value: 'Београд', order: 1, ruleIds: [] },
    },
    rules: {},
    topics: {},
    messages: {},
    knowledgeSources: {},
    agentRuns: {},
    activeProjectId: 'p1',
    activeRightTab: 'TOPICS',
    activeTopicId: null,
    legacyArchive: null,
  };
}

describe('runMigrations v1 → v2', () => {
  it('detects that a v1 blob needs upgrading and a v2 one does not', () => {
    expect(needsMigration(v1Workspace())).toBe(true);
    expect(needsMigration(createEmptyWorkspace())).toBe(false);
    expect(WORKSPACE_SCHEMA_VERSION).toBe(LATEST_SCHEMA_VERSION);
  });

  it('splits flat rows into definitions and scoped values', () => {
    const { state, applied } = runMigrations(v1Workspace());
    expect(applied).toEqual([2]);

    const definitions = state.fieldDefinitions as Record<string, FieldDefinition>;
    expect(Object.keys(definitions)).toHaveLength(2);
    expect(definitions['field-a'].key).toBe('Инвеститор');
    expect(definitions['field-a'].namespace).toBe('МЕТА');
    // Rules stay attached to the definition, not the value.
    expect(definitions['field-a'].ruleIds).toEqual(['r1']);

    const values = Object.values(state.fieldValues as Record<string, unknown>);
    expect(values).toHaveLength(2);
  });

  it('reuses the legacy row id as the definition id so document tokens survive', () => {
    // Task B tokens bind by fieldId; re-minting here would orphan every token.
    const { state } = runMigrations(v1Workspace());
    expect(Object.keys(state.fieldDefinitions as object).sort()).toEqual(['field-a', 'field-b']);
  });

  it('backfills every value with a manual source, draft status, and no approval', () => {
    const { state } = runMigrations(v1Workspace());
    const values = Object.values(state.fieldValues as Record<string, Record<string, unknown>>);
    for (const value of values) {
      const history = value.sourceHistory as { kind: string }[];
      expect(history).toHaveLength(1);
      expect(history[0].kind).toBe('manual');
      expect(value.status).toBe('draft');
      // §5: never silently approved or verified.
      expect(value.approval).toEqual({ state: 'unapproved' });
    }
  });

  it('puts every migrated field in the project section (§1.3)', () => {
    const { state } = runMigrations(v1Workspace());
    const definitions = Object.values(state.fieldDefinitions as Record<string, FieldDefinition>);
    expect(definitions.every((d) => d.sectionKey === 'project')).toBe(true);
    expect(definitions.every((d) => d.valueType === 'text')).toBe(true);
  });

  it('creates the organization tier and links existing projects to it', () => {
    const { state } = runMigrations(v1Workspace());
    const organizations = state.organizations as Record<string, { projectIds: string[] }>;
    const organizationId = state.activeOrganizationId as string;
    expect(organizations[organizationId].projectIds).toEqual(['p1']);
    const projects = state.projects as Record<string, { organizationId?: string }>;
    expect(projects.p1.organizationId).toBe(organizationId);
  });

  it('creates the individuals, plans, and asset collections and a stub user', () => {
    const { state } = runMigrations(v1Workspace());
    expect(state.individuals).toEqual({});
    expect(state.plans).toEqual({});
    expect(state.assets).toEqual({});
    // The audit trail records a stub actor honestly rather than inventing a user.
    expect(state.localUser).toMatchObject({ isStub: true });
  });

  it('drops the flat collection and stamps the new version', () => {
    const { state } = runMigrations(v1Workspace());
    expect(state.nominalData).toBeUndefined();
    expect(state.schemaVersion).toBe(2);
  });

  it('produces a blob that passes full v2 schema validation', () => {
    const { state } = runMigrations(v1Workspace());
    const parsed = workspaceStateSchema.safeParse(state);
    expect(parsed.success).toBe(true);
  });

  it('leaves an already-current blob untouched', () => {
    const current = createEmptyWorkspace();
    const { state, applied } = runMigrations(current);
    expect(applied).toEqual([]);
    expect(state.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
  });

  it('stops rather than looping when no migration is registered for a version', () => {
    const { applied, notes } = runMigrations({ schemaVersion: 0 });
    expect(applied).toEqual([]);
    expect(notes.join(' ')).toContain('No migration registered');
  });

  it('does not throw on a blob that is not an object', () => {
    expect(runMigrations(null).state).toEqual({});
    expect(runMigrations('nonsense').applied).toEqual([]);
  });

  it('skips rows with a blank key but keeps rows with a blank value', () => {
    const raw = v1Workspace();
    raw.nominalData = {
      blank: { id: 'blank', projectId: 'p1', key: '   ', value: 'orphan', order: 0, ruleIds: [] },
      kept: { id: 'kept', projectId: 'p1', key: 'Area', value: '', order: 1, ruleIds: [] },
    };
    const { state } = runMigrations(raw);
    expect(Object.keys(state.fieldDefinitions as object)).toEqual(['kept']);
    const value = Object.values(state.fieldValues as Record<string, Record<string, unknown>>)[0];
    expect(value.value).toEqual({ type: 'text', text: '' });
    // An empty v1 string is an ordinary draft, not the pack-required `empty`.
    expect(value.status).toBe('draft');
  });
});
