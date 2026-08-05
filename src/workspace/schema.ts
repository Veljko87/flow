import { z } from 'zod';
import {
  assetSchema,
  fieldDefinitionSchema,
  individualSchema,
  localUserSchema,
  organizationSchema,
  planSchema,
  scopedFieldValueSchema,
  DEFAULT_LOCAL_USER,
} from './data/types';
import type { Organization } from './data/types';

/** The v2 data model lives in `./data/types`; re-exported so consumers have one import. */
export * from './data/types';

/**
 * Phase 2A workspace state — the document-first replacement for the node-graph
 * state in `src/store/useFlowStore.ts`.
 *
 * Deliberately free of any React Flow / node-canvas import so the workspace
 * model can be reasoned about (and tested) without the canvas. Entity shapes
 * follow PHASE_2A_PAGE_EDITOR_REDESIGN.md §23.
 *
 * Collections are normalized (`Record<id, entity>`) because every entity in the
 * spec references others by id (`phaseIds`, `documentIds`, `topicIds`,
 * `messageIds`, …); nesting them would force deep updates on every edit.
 *
 * No `any` anywhere in this module — CLAUDE.md forbids it in store/schema code.
 * Genuinely opaque payloads (editor JSON, rule definitions, agent plans) are
 * `unknown`, which keeps them type-safe at the boundary.
 */

/**
 * v1 → v2: Nominal Data splits into `fieldDefinitions` + `fieldValues`, gains
 * status/approval/source, and an organization tier appears above projects.
 * `src/workspace/migrations.ts` upgrades persisted v1 blobs.
 */
export const WORKSPACE_SCHEMA_VERSION = 2;

/** Local id helper — kept here so this module doesn't import canvas code. */
export const newId = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;

/* ------------------------------------------------------------------ */
/* Document settings                                                   */
/* ------------------------------------------------------------------ */

export const pageSizeSchema = z.enum(['A4', 'A3', 'Letter', 'Legal']);
export type PageSize = z.infer<typeof pageSizeSchema>;

export const orientationSchema = z.enum(['portrait', 'landscape']);
export type Orientation = z.infer<typeof orientationSchema>;

/** Page margins in millimetres, one per side (spec §8 defaults: 25/20/25/25). */
export const pageMarginsSchema = z.object({
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  left: z.number(),
});
export type PageMargins = z.infer<typeof pageMarginsSchema>;

export const documentSettingsSchema = z.looseObject({
  pageSize: pageSizeSchema,
  orientation: orientationSchema,
  margins: pageMarginsSchema,
  /** 1 = 100%. Persisted per document (spec §Task B.2). */
  zoom: z.number(),
  fontFamily: z.string(),
  /** Body size in pt. */
  fontSize: z.number(),
  /**
   * View-only preference (spec §11): decorations must never alter stored text
   * and must never print.
   */
  showNonPrintingCharacters: z.boolean(),
  pageNumbering: z.boolean(),
});
export type DocumentSettings = z.infer<typeof documentSettingsSchema>;

export const DEFAULT_DOCUMENT_SETTINGS: DocumentSettings = {
  pageSize: 'A4',
  orientation: 'portrait',
  margins: { top: 25, right: 20, bottom: 25, left: 25 },
  zoom: 1,
  fontFamily: 'Arial',
  fontSize: 11,
  showNonPrintingCharacters: false,
  pageNumbering: false,
};

/* ------------------------------------------------------------------ */
/* Core hierarchy: Project → Phase → Document                          */
/* ------------------------------------------------------------------ */

export const projectSchema = z.looseObject({
  id: z.string(),
  /** Owning organization (v2). Optional so v1 blobs still parse before upgrade. */
  organizationId: z.string().optional(),
  name: z.string(),
  /** Project-level system prompt injected into every chat surface (spec §6). */
  aiInstructions: z.string(),
  aiInstructionsEnabled: z.boolean(),
  aiInstructionsUpdatedAt: z.string().optional(),
  /** Simple version recovery (spec §6: "preserve previous value"). */
  aiInstructionsPrevious: z.string().optional(),
  globalKnowledgeSourceIds: z.array(z.string()),
  phaseIds: z.array(z.string()),
  activePhaseId: z.string(),
  activeDocumentId: z.string(),
});
export type Project = z.infer<typeof projectSchema>;

export const phaseSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  documentIds: z.array(z.string()),
  order: z.number(),
});
export type Phase = z.infer<typeof phaseSchema>;

export const flowDocumentSchema = z.looseObject({
  id: z.string(),
  phaseId: z.string(),
  name: z.string(),
  /**
   * Structured editor JSON (spec §8: "not uncontrolled HTML"). `unknown`
   * because the concrete shape is owned by the editor framework chosen in
   * Task B; it is validated at the editor boundary, not here.
   */
  editorContent: z.unknown(),
  /**
   * Raw Phase 1 `template` HTML carried across by migration, when the document
   * originated from a node-canvas Document node. Task B converts this into
   * `editorContent` on first open. Kept separate (rather than shoved into
   * `editorContent`) so no real user content is lost before the editor exists
   * to interpret it — spec §24 "never silently discard existing saved work".
   */
  legacyTemplate: z.string().optional(),
  /** Export filename pattern from Phase 1; may contain placeholders. */
  filenamePattern: z.string().optional(),
  topicIds: z.array(z.string()),
  settings: documentSettingsSchema,
  order: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FlowDocument = z.infer<typeof flowDocumentSchema>;

/* ------------------------------------------------------------------ */
/* Nominal Data + Rules                                                */
/* ------------------------------------------------------------------ */

/**
 * The v1 flat Nominal Data row, kept only so the v1 → v2 migration has a name
 * for what it reads. Nothing in the live application produces it.
 */
export const legacyNominalDataFieldSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  key: z.string(),
  value: z.string(),
  namespace: z.string().optional(),
  order: z.number(),
  ruleIds: z.array(z.string()),
});
export type LegacyNominalDataField = z.infer<typeof legacyNominalDataFieldSchema>;

export const ruleStatusSchema = z.enum(['idle', 'valid', 'error']);
export type RuleStatus = z.infer<typeof ruleStatusSchema>;

export const ruleSchema = z.looseObject({
  id: z.string(),
  fieldId: z.string(),
  /** The user's natural-language instruction, kept verbatim (spec §14.8). */
  sourceInstruction: z.string(),
  /**
   * Executable half. Evaluated ONLY through the Phase 1 `formula.ts` sandbox
   * with an allowlisted scope — never unrestricted JS (spec §14).
   */
  executableDefinition: z.unknown(),
  enabled: z.boolean(),
  status: ruleStatusSchema,
  lastResult: z.unknown().optional(),
  error: z.string().optional(),
});
export type Rule = z.infer<typeof ruleSchema>;

/* ------------------------------------------------------------------ */
/* Topics                                                              */
/* ------------------------------------------------------------------ */

export const topicSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  /** Document-specific by default; multiple ids only when explicitly shared. */
  documentIds: z.array(z.string()),
  name: z.string(),
  instructions: z.string(),
  localKnowledgeSourceIds: z.array(z.string()),
  messageIds: z.array(z.string()),
  order: z.number(),
  shared: z.boolean(),
});
export type Topic = z.infer<typeof topicSchema>;

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

export const chatScopeTypeSchema = z.enum(['topic', 'nominal-data', 'rule', 'agent']);
export type ChatScopeType = z.infer<typeof chatScopeTypeSchema>;

export const chatRoleSchema = z.enum(['user', 'assistant', 'system']);
export const chatContentTypeSchema = z.enum(['text', 'table', 'proposal', 'error']);

export const chatMessageSchema = z.looseObject({
  id: z.string(),
  scopeType: chatScopeTypeSchema,
  scopeId: z.string(),
  role: chatRoleSchema,
  contentType: chatContentTypeSchema,
  content: z.unknown(),
  provenance: z.unknown().optional(),
  createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

/* ------------------------------------------------------------------ */
/* Knowledge sources                                                   */
/* ------------------------------------------------------------------ */

export const knowledgeSourceTypeSchema = z.enum([
  'nominal-data',
  'file',
  'webpage',
  'text',
  'web-search',
]);
export type KnowledgeSourceType = z.infer<typeof knowledgeSourceTypeSchema>;

export const knowledgeSourceSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  type: knowledgeSourceTypeSchema,
  name: z.string(),
  /** A reference (path/url/id) — never an API key or secret (spec §24). */
  reference: z.string(),
  /**
   * Fetched or entered text — still never a credential, just the content
   * itself (spec §24: "persist source references, not API keys" extends
   * naturally to the content those references resolve to). Absent for a
   * `nominal-data` source, whose content is resolved live at chat time
   * rather than cached, since Nominal Data changes underneath it.
   */
  content: z.string().optional(),
  scope: z.enum(['global', 'topic']),
  status: z.enum(['idle', 'loading', 'ready', 'error']),
  error: z.string().optional(),
  enabled: z.boolean(),
});
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;

/* ------------------------------------------------------------------ */
/* Agent                                                               */
/* ------------------------------------------------------------------ */

export const agentRunStatusSchema = z.enum([
  'draft',
  'planning',
  'awaiting-approval',
  'generating',
  'ready',
  'applied',
  'error',
]);
export type AgentRunStatus = z.infer<typeof agentRunStatusSchema>;

export const agentRunSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  instruction: z.string(),
  targetScope: z.unknown(),
  sourceIds: z.array(z.string()),
  topicIds: z.array(z.string()),
  plan: z.unknown(),
  proposedOperations: z.array(z.unknown()),
  /** Operations a run's own operations-stage response failed Zod validation on (brief AC "Invalid Agent operation rejection"), shown alongside the diff rather than silently dropped. */
  rejectedOperations: z.array(z.unknown()).optional(),
  status: agentRunStatusSchema,
  createdAt: z.string(),
  error: z.string().optional(),
  /** Captured immediately before `applyAgentRun` mutates anything, so `undoAgentRun` can restore exactly (brief §20 step 11: "support undo"). */
  undoSnapshot: z.unknown().optional(),
  undone: z.boolean().optional(),
});
export type AgentRun = z.infer<typeof agentRunSchema>;

/* ------------------------------------------------------------------ */
/* Editor extension points (types only in Task A)                      */
/* ------------------------------------------------------------------ */

/**
 * Attributes of an inline Nominal Data token in document/prompt content.
 * Bound by stable `fieldId`; `namespace`/`key` are carried for display and for
 * rendering an unresolved state when the field is gone (spec §13, Task C.2).
 */
export type NominalDataTokenAttrs = {
  fieldId: string;
  namespace: string;
  key: string;
  /** 'live' resolves reactively; 'detached' was inserted as plain text. */
  mode: 'live' | 'detached';
};

/** Provenance carried by AI content inserted into a document (spec §16). */
export type ResponseProvenance = {
  topicId: string;
  responseId: string;
  prompt: string;
  createdAt: string;
  model: string;
  sourceIds: string[];
  linked: boolean;
};

/* ------------------------------------------------------------------ */
/* Legacy archive (Phase 1 preservation)                               */
/* ------------------------------------------------------------------ */

/**
 * Anything from the Phase 1 node graph that could not be converted is kept
 * verbatim here. Spec §24: "never silently discard existing saved work."
 */
export const legacyArchiveSchema = z.looseObject({
  /** Which localStorage key it came from. */
  sourceKey: z.string(),
  archivedAt: z.string(),
  /** Raw Phase 1 payload, untouched. */
  payload: z.unknown(),
  /** Human-readable summary shown once in the UI. */
  summary: z.string(),
  /** Cleared once the user dismisses the notice. */
  acknowledged: z.boolean(),
});
export type LegacyArchive = z.infer<typeof legacyArchiveSchema>;

/* ------------------------------------------------------------------ */
/* Workspace root                                                      */
/* ------------------------------------------------------------------ */

export const workspaceStateSchema = z.looseObject({
  schemaVersion: z.number().int().min(1),
  /** Organization tier (v2) — individuals and plans are shared across projects. */
  organizations: z.record(z.string(), organizationSchema),
  activeOrganizationId: z.string(),
  projects: z.record(z.string(), projectSchema),
  phases: z.record(z.string(), phaseSchema),
  documents: z.record(z.string(), flowDocumentSchema),
  /** Nominal Data v2: what a field is… */
  fieldDefinitions: z.record(z.string(), fieldDefinitionSchema),
  /** …and what it holds, per scope, with status/approval/source. */
  fieldValues: z.record(z.string(), scopedFieldValueSchema),
  individuals: z.record(z.string(), individualSchema),
  plans: z.record(z.string(), planSchema),
  /** Asset metadata; bytes live in IndexedDB (commit 5). */
  assets: z.record(z.string(), assetSchema),
  /** Stub actor for the audit trail — see `localUserSchema`. */
  localUser: localUserSchema,
  rules: z.record(z.string(), ruleSchema),
  topics: z.record(z.string(), topicSchema),
  messages: z.record(z.string(), chatMessageSchema),
  knowledgeSources: z.record(z.string(), knowledgeSourceSchema),
  agentRuns: z.record(z.string(), agentRunSchema),
  activeProjectId: z.string(),
  /** Right-panel tab — exactly three, per spec §15. */
  activeRightTab: z.enum(['TOPIC', 'TOPICS', 'NOMINAL DATA']),
  activeTopicId: z.string().nullable(),
  legacyArchive: legacyArchiveSchema.nullable(),
});
export type WorkspaceState = z.infer<typeof workspaceStateSchema>;

export type RightTab = WorkspaceState['activeRightTab'];
export const RIGHT_TABS: readonly RightTab[] = ['TOPIC', 'TOPICS', 'NOMINAL DATA'] as const;

/* ------------------------------------------------------------------ */
/* Factories                                                           */
/* ------------------------------------------------------------------ */

export function createDocument(phaseId: string, name: string, order: number): FlowDocument {
  const now = new Date().toISOString();
  return {
    id: `doc-${newId()}`,
    phaseId,
    name,
    editorContent: null,
    topicIds: [],
    settings: { ...DEFAULT_DOCUMENT_SETTINGS, margins: { ...DEFAULT_DOCUMENT_SETTINGS.margins } },
    order,
    createdAt: now,
    updatedAt: now,
  };
}

export function createPhase(projectId: string, name: string, order: number): Phase {
  return { id: `phase-${newId()}`, projectId, name, documentIds: [], order };
}

export function createOrganization(name = 'My Organization'): Organization {
  return { id: `org-${newId()}`, name, projectIds: [], individualIds: [], planIds: [] };
}

export function createProject(organizationId: string, name: string): Project {
  return {
    id: `proj-${newId()}`,
    organizationId,
    name,
    aiInstructions: '',
    aiInstructionsEnabled: false,
    globalKnowledgeSourceIds: [],
    phaseIds: [],
    activePhaseId: '',
    activeDocumentId: '',
  };
}

/** A brand-new workspace: one organization, one project, one phase, one document. */
export function createEmptyWorkspace(projectName = 'Untitled Project'): WorkspaceState {
  const organization = createOrganization();
  const project = createProject(organization.id, projectName);
  const phase = createPhase(project.id, 'Phase 1', 0);
  const document = createDocument(phase.id, 'Document 1', 0);

  phase.documentIds = [document.id];
  project.phaseIds = [phase.id];
  project.activePhaseId = phase.id;
  project.activeDocumentId = document.id;
  organization.projectIds = [project.id];

  return {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    organizations: { [organization.id]: organization },
    activeOrganizationId: organization.id,
    projects: { [project.id]: project },
    phases: { [phase.id]: phase },
    documents: { [document.id]: document },
    fieldDefinitions: {},
    fieldValues: {},
    individuals: {},
    plans: {},
    assets: {},
    localUser: { ...DEFAULT_LOCAL_USER },
    rules: {},
    topics: {},
    messages: {},
    knowledgeSources: {},
    agentRuns: {},
    activeProjectId: project.id,
    activeRightTab: 'TOPICS',
    activeTopicId: null,
    legacyArchive: null,
  };
}
