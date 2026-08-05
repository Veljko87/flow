import { create } from 'zustand';
import type { Editor, JSONContent } from '@tiptap/core';
import {
  createDocument,
  createEmptyWorkspace,
  createPhase,
  createProject,
  newId,
  workspaceStateSchema,
} from './schema';
import type {
  AgentRun,
  ChatMessage,
  DocumentSettings,
  FlowDocument,
  KnowledgeSource,
  KnowledgeSourceType,
  Phase,
  RightTab,
  Rule,
  Topic,
  WorkspaceState,
} from './schema';
import { migrateFromPhase1, parseWorkspace, PHASE_1_STORAGE_KEY } from './migrate';
import { needsMigration, runMigrations } from './migrations';
import {
  approveValue,
  confirmValue,
  correctValue,
  createComputedValue,
  createExtractedValue,
  createManualValue,
  invalidateDependents,
  markValuesStaleForAsset,
  revokeApproval,
} from './data/values';
import { UNAPPROVED } from './data/types';
import type { Asset, FieldDefinition, FieldValue, FieldValueType, ScopedFieldValue, ScopeType, ValueSource } from './data/types';
import { resolveAllFields, resolveField, scopeIdFor } from './data/resolve';
import { streamClaude } from './data/claudeClient';
import type { ClaudeTurn } from './data/claudeClient';
import {
  buildKnowledgeContextBlock,
  buildTopicChatSystemPrompt,
  buildTopicChatTurns,
  parseTableResponse,
} from './data/topicChat';
import { buildNominalDataChatSystemPrompt, parseProposalResponse } from './data/nominalDataChat';
import type { ProposalMessageContent } from './data/nominalDataChat';
import type { KnowledgeContextSource, TableMessageContent, TopicChatOutputFormat } from './data/topicChat';
import { computeMissingRequiredFields } from './data/dashboard';
import { applyOperationToDocumentContent, isDocumentContentOp, parseAgentOperations } from './data/agentOps';
import type { AgentOperation, DocumentContentOp } from './data/agentOps';
import { buildRuleChatSystemPrompt, parseRuleProposal, testRuleExpression } from './data/ruleChat';
import type { RuleAvailableField, RuleExecutableDefinition, RuleProposalMessageContent } from './data/ruleChat';
import { buildWorkflowDefinition, newFieldDefinitionsFrom } from './data/workflow';
import type { WorkflowDefinition } from './data/workflow';
import { sanitizeVarName } from '../engine/formula';
import { getFunctionScope } from '../function-packs';
import {
  buildAgentOperationsSystemPrompt,
  buildAgentPlanSystemPrompt,
  buildTopicTranscript,
  parseAgentPlan,
} from './data/agent';
import type { AgentPlan, AgentScope, AgentTargetDocument, AgentTopicContext } from './data/agent';

type ExtractionSource = Omit<Extract<ValueSource, { kind: 'ai_extraction' }>, 'kind'>;
/** Which organization / project / phase / document a value is being authored at. */
type ValueScope = { scopeType: ScopeType; scopeId: string };

/** Topic Chat streaming status, keyed by assistant message id. Never persisted. */
export type ChatStreamStatus = {
  status: 'pending' | 'streaming' | 'done' | 'error';
  text: string;
  error?: string;
};

export const WORKSPACE_STORAGE_KEY = 'fluxdoc-workspace';

/**
 * Phase 2A workspace store.
 *
 * Deliberately NOT using zustand's `persist` middleware: this store has to do
 * three things on load that the middleware makes awkward — Zod-validate the
 * blob, recover (rather than throw) when it is corrupt, and fall back to
 * migrating the Phase 1 `fluxdoc-canvas` key when no Phase 2A state exists yet.
 * Persistence is an explicit debounced subscription instead.
 */

type WorkspaceActions = {
  /* selection */
  setActivePhase: (phaseId: string) => void;
  setActiveDocument: (documentId: string) => void;
  setRightTab: (tab: RightTab) => void;
  setActiveTopic: (topicId: string | null) => void;
  /** Move to the previous/next document across the whole phase order. */
  stepDocument: (delta: 1 | -1) => void;

  /* project */
  renameProject: (name: string) => void;
  /** Persists the text, stamps the save time, and stashes the prior value (§6 "preserve previous value"). */
  setProjectAiInstructions: (text: string) => void;
  /** Enable/disable without deleting (§6) — the text survives being switched off. */
  setProjectAiInstructionsEnabled: (enabled: boolean) => void;
  /** Swaps current/previous, so restoring is itself reversible. */
  restorePreviousProjectAiInstructions: () => void;

  /* phases */
  addPhase: (name?: string) => string;
  renamePhase: (phaseId: string, name: string) => void;
  duplicatePhase: (phaseId: string) => void;
  reorderPhase: (phaseId: string, toIndex: number) => void;
  deletePhase: (phaseId: string) => void;

  /* documents */
  addDocument: (phaseId: string, name?: string) => string;
  renameDocument: (documentId: string, name: string) => void;
  duplicateDocument: (documentId: string) => void;
  reorderDocument: (documentId: string, toIndex: number) => void;
  moveDocumentToPhase: (documentId: string, phaseId: string) => void;
  deleteDocument: (documentId: string) => void;
  updateDocumentContent: (documentId: string, editorContent: unknown) => void;
  /** Page size, orientation, margins, zoom, and view preferences (spec §Task B.2). */
  updateDocumentSettings: (documentId: string, patch: Partial<DocumentSettings>) => void;

  /* topics */
  addTopic: (documentId: string, name?: string) => string;
  renameTopic: (topicId: string, name: string) => void;
  /** Grounds Topic Chat (§16) — injected into its system prompt every turn. */
  setTopicInstructions: (topicId: string, instructions: string) => void;
  duplicateTopic: (topicId: string) => void;
  reorderTopic: (topicId: string, toIndex: number) => void;
  deleteTopic: (topicId: string) => void;

  /* nominal data field definitions (Nominal Data brief §12: add/rename/delete/reorder row) */
  /** Ad hoc field creation. Returns '' and does nothing on a duplicate key within the same scope type. */
  addFieldDefinition: (input: {
    key: string;
    sectionKey: string;
    scopeType?: ScopeType;
    valueType?: FieldValueType;
    namespace?: string;
    required?: boolean;
    /** §3.3 — only meaningful when valueType is 'date'. */
    isDeadline?: boolean;
    deadlineKind?: string;
  }) => string;
  renameFieldDefinitionKey: (fieldId: string, key: string) => void;
  /** Removes the definition and every value recorded against it. */
  deleteFieldDefinition: (fieldId: string) => void;
  /** Reorders within the definition's own section. */
  reorderFieldDefinition: (fieldId: string, toIndex: number) => void;
  /** Moves a field to a different section (audit B3), appended at the end of its new section's order. No-op if the field is already there. */
  moveFieldDefinitionToSection: (fieldId: string, sectionKey: string) => void;

  /**
   * Records an uploaded image as both an `Asset` (metadata — bytes already
   * live in IndexedDB, see `data/imageUpload.ts`) and the field's value.
   * Brief §4.1.
   */
  setImageFieldValue: (
    fieldId: string,
    scope: ValueScope,
    upload: { assetId: string; fileName: string; mimeType: string; width: number; height: number; byteSize: number; contentHash: string },
    options?: { altText?: string; caption?: string },
  ) => void;

  /* nominal data values (task brief §2) */
  setFieldValue: (fieldId: string, scope: ValueScope, value: FieldValue) => void;
  recordExtractedValue: (
    fieldId: string,
    scope: ValueScope,
    value: FieldValue,
    extraction: ExtractionSource,
  ) => void;
  /** §2.1 — verifies without approving; the extraction record is preserved. */
  confirmFieldValue: (valueId: string) => void;
  approveFieldValue: (valueId: string, note?: string) => void;
  revokeFieldApproval: (valueId: string) => void;
  /** AC 4 — every value extracted from this asset becomes `stale`. */
  markAssetReplaced: (assetId: string) => string[];

  /* legacy */
  acknowledgeLegacyArchive: () => void;

  /* testing / import */
  replaceWorkspace: (next: WorkspaceState) => void;

  /* topic chat (Phase 2A §16) */
  /** The centre document's live TipTap instance, set by WorkspaceShell as documents mount/unmount. */
  setActiveEditor: (editor: Editor | null) => void;
  /** Appends a user turn + a streaming assistant reply to the Topic's conversation. */
  sendTopicMessage: (
    topicId: string,
    promptText: string,
    model: string,
    outputFormat?: TopicChatOutputFormat,
    useGlobalKnowledge?: boolean,
  ) => void;
  /** Re-streams the same preceding user prompt into the same assistant message, in its original format. */
  regenerateTopicMessage: (assistantMessageId: string) => void;
  /** Stops an in-flight reply, keeping whatever text streamed so far. */
  cancelTopicMessage: (assistantMessageId: string) => void;
  /** "Insert as editable copy" (§16) — plain paragraphs or a real table at the cursor, no live link. */
  insertTopicMessageIntoDocument: (messageId: string) => void;
  /** "Insert as linked content" (§16) — same content, wrapped with provenance the reader can inspect. */
  insertTopicMessageAsLinkedContent: (messageId: string) => void;
  /** "Edit before insertion" (§16) for a table response — replaces its rows wholesale. */
  setTableMessageRows: (messageId: string, rows: string[][]) => void;
  /** Drag-and-drop into the document (§16 "drag into active document") — drops at the cursor position under the pointer, as an editable copy. */
  insertTopicMessageAtPosition: (messageId: string, pos: number) => void;

  /* Global Knowledge (§21) */
  /** Adds a source at project scope ('global') or Topic scope ('topic', with topicId). A 'webpage' source fetches its content immediately. */
  addKnowledgeSource: (input: {
    scope: 'global' | 'topic';
    topicId?: string;
    type: KnowledgeSourceType;
    name: string;
    reference: string;
    content?: string;
  }) => string;
  toggleKnowledgeSourceEnabled: (id: string) => void;
  /** Retries a 'webpage' source's fetch after it errored. */
  refetchKnowledgeSource: (id: string) => void;
  removeKnowledgeSource: (id: string) => void;

  /* Nominal Data Chat (§19) — project-scoped, not tied to any Topic. */
  sendNominalDataChatMessage: (
    promptText: string,
    model: string,
    proposeMode?: boolean,
    useGlobalKnowledge?: boolean,
  ) => void;
  regenerateNominalDataChatMessage: (assistantMessageId: string) => void;
  /** Writes a proposal's value through the same manual-entry path as typing it in; a no-op if no field matches its key. */
  applyDataProposal: (messageId: string, proposalIndex: number) => void;
  rejectDataProposal: (messageId: string, proposalIndex: number) => void;
  /** "Edit" before applying (§19). */
  setDataProposalValue: (messageId: string, proposalIndex: number, value: string) => void;

  /* Agent mode (§20) — plan, then approve, then operations, then diff, then apply, with undo. */
  /** Creates the run and immediately requests its plan. Returns '' (creates nothing) for a blank instruction or empty scope. */
  startAgentRun: (input: {
    scope: AgentScope;
    documentIds: string[];
    topicIds: string[];
    useGlobalKnowledge: boolean;
    instruction: string;
    model: string;
  }) => string;
  /** Re-requests the plan, e.g. after editing the instruction post-error. */
  regenerateAgentPlan: (runId: string, model: string) => void;
  /** User approval of the plan (§20 step 6) — moves to the operations stage. */
  approveAgentPlan: (runId: string, model: string) => void;
  /** Re-rolls operations for the same approved plan. */
  regenerateAgentOperations: (runId: string, model: string) => void;
  /** Aborts an in-flight plan/operations request. */
  cancelAgentRun: (runId: string) => void;
  /** Deletes a not-yet-applied run to start over. */
  discardAgentRun: (runId: string) => void;
  /** Applies every valid proposed operation transactionally; snapshots prior state first (§20 steps 10-11). */
  applyAgentRun: (runId: string) => void;
  /** Restores the pre-apply snapshot (§20 step 11). */
  undoAgentRun: (runId: string) => void;

  /* Rule Chat (§14) — per-field, scoped by fieldId; reuses cancelTopicMessage generically. */
  sendRuleChatMessage: (fieldId: string, promptText: string, model: string, useGlobalKnowledge?: boolean) => void;
  regenerateRuleChatMessage: (assistantMessageId: string) => void;
  /** Creates a real Rule from a proposal whose client-side test already succeeded — a no-op otherwise (never confirms an untested/failed rule). */
  confirmRuleProposal: (messageId: string) => void;
  /** Re-evaluates a saved rule against current values without writing anything (§14 "test"). */
  testRule: (ruleId: string) => void;
  /** Re-evaluates and, on success, writes the field's value as a `computed` source; on failure only the rule's error status changes — never a silent overwrite. */
  applyRuleValue: (ruleId: string) => void;
  toggleRuleEnabled: (ruleId: string) => void;
  deleteRule: (ruleId: string) => void;
  /** Edits a saved rule's expression, resetting it to untested ('idle') until Test/Apply runs again. */
  setRuleExpression: (ruleId: string, expression: string) => void;

  /* Save/load workflow (audit A1) — structure only: phases, documents, field definitions. Never values, Topics, rules, or messages. */
  /** Captures the active project's phase/document structure and the current field definitions. `null` if there's no active project. */
  buildActiveProjectWorkflow: (name: string) => WorkflowDefinition | null;
  /** Creates a new project reproducing a workflow's structure, adds any field definitions it doesn't already have, and switches to it. Returns the new project id. */
  loadWorkflowIntoNewProject: (definition: WorkflowDefinition) => string;
};

/** Ephemeral UI/session state — deliberately outside WorkspaceState so it is never persisted or Zod-validated. */
type EphemeralUIState = {
  chatStreamState: Record<string, ChatStreamStatus>;
  activeEditor: Editor | null;
};

export type WorkspaceStore = WorkspaceState & WorkspaceActions & EphemeralUIState;

/* ------------------------------------------------------------------ */
/* Load                                                                */
/* ------------------------------------------------------------------ */

function readJson(key: string): unknown {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/**
 * Load order: existing Phase 2A state → migrate Phase 1 canvas → fresh.
 * Never throws; a corrupt blob is preserved and a clean workspace is started.
 */
export function loadInitialWorkspace(): WorkspaceState {
  const existing = readJson(WORKSPACE_STORAGE_KEY);
  if (existing !== null) return upgradeAndParse(existing);

  const legacy = readJson(PHASE_1_STORAGE_KEY);
  if (legacy !== null) return migrateFromPhase1(legacy).workspace;

  return createEmptyWorkspace();
}

/**
 * Run any pending schema migrations, then validate.
 *
 * The pre-migration blob is archived verbatim before the upgrade. The v1 → v2
 * migration is forward-only (see `migrations.ts`), so the archive is the only
 * route back — without it an upgrade would be an irreversible rewrite of the
 * user's saved work, which spec §24 forbids.
 */
export function upgradeAndParse(raw: unknown): WorkspaceState {
  if (!needsMigration(raw)) return parseWorkspace(raw).workspace;

  const { state, applied, notes } = runMigrations(raw);
  const { workspace } = parseWorkspace(state);
  // A recovered workspace already carries its own archive; don't overwrite it.
  if (workspace.legacyArchive === null) {
    workspace.legacyArchive = {
      sourceKey: WORKSPACE_STORAGE_KEY,
      archivedAt: new Date().toISOString(),
      payload: raw,
      summary:
        `Your saved data was upgraded to schema v${applied[applied.length - 1] ?? '?'}. ` +
        `${notes.join(' ')} The previous version is kept unchanged in case anything looks wrong.`,
      acknowledged: false,
    };
  }
  return workspace;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Documents of a phase in persisted order. */
function orderedDocuments(state: WorkspaceState, phaseId: string): FlowDocument[] {
  const phase = state.phases[phaseId];
  if (!phase) return [];
  return phase.documentIds
    .map((id) => state.documents[id])
    .filter((d): d is FlowDocument => d !== undefined);
}

/** Every document across every phase, in phase order then document order. */
export function flattenDocuments(state: WorkspaceState): FlowDocument[] {
  const project = state.projects[state.activeProjectId];
  if (!project) return [];
  return project.phaseIds
    .map((id) => state.phases[id])
    .filter((p): p is Phase => p !== undefined)
    .sort((a, b) => a.order - b.order)
    .flatMap((p) => orderedDocuments(state, p.id));
}

function touch(doc: FlowDocument): FlowDocument {
  return { ...doc, updatedAt: new Date().toISOString() };
}

function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/** The value authored for a field at exactly this scope — not an inherited one. */
function findScopedValue(
  values: Record<string, ScopedFieldValue>,
  fieldId: string,
  scope: { scopeType: ScopedFieldValue['scopeType']; scopeId: string },
): ScopedFieldValue | undefined {
  return Object.values(values).find(
    (v) => v.fieldId === fieldId && v.scopeType === scope.scopeType && v.scopeId === scope.scopeId,
  );
}

function moveInArray<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

/* ------------------------------------------------------------------ */
/* Topic chat streaming                                                */
/* ------------------------------------------------------------------ */

/**
 * One in-flight controller per assistant message, mirroring the Phase 1 LLM
 * runner's discipline (`src/store/llmRunner.ts`): superseded/cancelled
 * requests abort rather than racing to write a stale result.
 */
const chatControllers = new Map<string, AbortController>();

function modelFromProvenance(provenance: unknown): string {
  if (typeof provenance === 'object' && provenance !== null && 'model' in provenance) {
    const model = (provenance as { model: unknown }).model;
    if (typeof model === 'string' && model.trim() !== '') return model;
  }
  return 'claude-sonnet-5';
}

function outputFormatFromProvenance(provenance: unknown): TopicChatOutputFormat {
  if (typeof provenance === 'object' && provenance !== null && 'outputFormat' in provenance) {
    const format = (provenance as { outputFormat: unknown }).outputFormat;
    if (format === 'table' || format === 'text') return format;
  }
  return 'text';
}

function globalKnowledgeFromProvenance(provenance: unknown): boolean {
  if (typeof provenance === 'object' && provenance !== null && 'useGlobalKnowledge' in provenance) {
    return (provenance as { useGlobalKnowledge: unknown }).useGlobalKnowledge === true;
  }
  return false;
}

/**
 * A `nominal-data` Global Knowledge source resolves live at chat time rather
 * than from cached `.content` — Nominal Data changes underneath it, and a
 * stale snapshot would actively mislead the chat it's meant to ground.
 */
function liveNominalDataSnapshot(state: WorkspaceStore): string {
  const project = state.projects[state.activeProjectId];
  if (!project) return '';
  const chain = {
    organizationId: project.organizationId,
    projectId: project.id,
    phaseId: project.activePhaseId,
    documentId: project.activeDocumentId,
  };
  const effective = resolveAllFields(state.fieldDefinitions, state.fieldValues, chain);
  return effective
    .filter((e) => e.value !== undefined)
    .map((e) => `${e.definition.namespace ? `${e.definition.namespace}:` : ''}${e.definition.key}: ${e.text}`)
    .join('\n');
}

function knowledgeSourceContent(source: KnowledgeSource, state: WorkspaceStore): string | undefined {
  return source.type === 'nominal-data' ? liveNominalDataSnapshot(state) : source.content;
}

/** Enabled global sources only (§21: "never include disabled sources silently"). */
function resolveGlobalKnowledgeContext(state: WorkspaceStore): string {
  const project = state.projects[state.activeProjectId];
  if (!project) return '';
  const sources: KnowledgeContextSource[] = project.globalKnowledgeSourceIds
    .map((id) => state.knowledgeSources[id])
    .filter((s): s is KnowledgeSource => s !== undefined && s.enabled)
    .map((s) => ({ name: s.name, content: knowledgeSourceContent(s, state) }));
  return buildKnowledgeContextBlock(sources);
}

/* ------------------------------------------------------------------ */
/* Nominal Data Chat streaming                                         */
/* ------------------------------------------------------------------ */

/** Nominal Data Chat is project-scoped, not tied to any Topic — its history lives under `scopeId: project.id`. */
function nominalDataChatHistory(state: WorkspaceStore, projectId: string): ChatMessage[] {
  return Object.values(state.messages)
    .filter((m) => m.scopeType === 'nominal-data' && m.scopeId === projectId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function proposeModeFromProvenance(provenance: unknown): boolean {
  if (typeof provenance === 'object' && provenance !== null && 'proposeMode' in provenance) {
    return (provenance as { proposeMode: unknown }).proposeMode === true;
  }
  return false;
}

/** Streams a Nominal Data Chat turn into an already-created assistant message, in place. */
async function streamIntoNominalDataMessage(
  assistantMessageId: string,
  model: string,
  turns: ClaudeTurn[],
  proposeMode: boolean,
  useGlobalKnowledge: boolean,
): Promise<void> {
  chatControllers.get(assistantMessageId)?.abort();
  const controller = new AbortController();
  chatControllers.set(assistantMessageId, controller);

  const state = useWorkspaceStore.getState();
  const project = state.projects[state.activeProjectId];
  if (!project) return;

  const snapshot = liveNominalDataSnapshot(state);
  const knowledgeContext = useGlobalKnowledge ? resolveGlobalKnowledgeContext(state) : '';
  const system = buildNominalDataChatSystemPrompt(project, snapshot, knowledgeContext, proposeMode);

  useWorkspaceStore.setState((s) => ({
    chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'pending', text: '' } },
  }));

  try {
    const text = await streamClaude(
      { model, maxTokens: 2048, system, messages: turns },
      {
        onText: (accumulated) => {
          useWorkspaceStore.setState((s) => ({
            chatStreamState: {
              ...s.chatStreamState,
              [assistantMessageId]: { status: 'streaming', text: accumulated },
            },
          }));
        },
      },
      controller.signal,
    );
    useWorkspaceStore.setState((s) => {
      const message = s.messages[assistantMessageId];
      if (!message) return s;
      // A propose-mode request that didn't parse falls back to raw text —
      // never fails silently (mirrors the table-response fallback).
      const proposal = proposeMode ? parseProposalResponse(text) : null;
      const updated: ChatMessage =
        proposal !== null
          ? { ...message, contentType: 'proposal', content: proposal }
          : { ...message, contentType: 'text', content: text };
      return {
        messages: { ...s.messages, [assistantMessageId]: updated },
        chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'done', text } },
      };
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return; // cancelled — see cancelTopicMessage
    const message = err instanceof Error ? err.message : 'Claude request failed.';
    useWorkspaceStore.setState((s) => ({
      chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'error', text: '', error: message } },
    }));
  } finally {
    chatControllers.delete(assistantMessageId);
  }
}

/* ------------------------------------------------------------------ */
/* Rule Chat (§14)                                                     */
/* ------------------------------------------------------------------ */

/** Rule Chat's conversation for one field lives under `scopeId: fieldId` — one field, one running history, however many rules it accumulates over time. */
function ruleChatHistory(state: WorkspaceStore, fieldId: string): ChatMessage[] {
  return Object.values(state.messages)
    .filter((m) => m.scopeType === 'rule' && m.scopeId === fieldId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Every other field's current effective value, as a rule variable. Excludes
 * the field the rule computes — referencing itself would make a `computed`
 * value depend on its own prior value, which `invalidateDependents` cannot
 * meaningfully invalidate and which is not a rule this product supports.
 */
function ruleAvailableFields(state: WorkspaceStore, excludeFieldId: string): RuleAvailableField[] {
  const project = state.projects[state.activeProjectId];
  if (!project) return [];
  const chain = {
    organizationId: project.organizationId,
    projectId: project.id,
    phaseId: project.activePhaseId,
    documentId: project.activeDocumentId,
  };
  const effective = resolveAllFields(state.fieldDefinitions, state.fieldValues, chain);
  return effective
    .filter((e) => e.definition.id !== excludeFieldId)
    .map((e) => ({ key: e.definition.key, varName: sanitizeVarName(e.definition.key), valueText: e.text }));
}

function ruleVarsAndFuncs(availableFields: readonly RuleAvailableField[]): {
  vars: Record<string, string | number>;
  funcs: Record<string, unknown>;
} {
  const vars: Record<string, string | number> = {};
  for (const f of availableFields) vars[f.varName] = f.valueText;
  return { vars, funcs: getFunctionScope() };
}

/** Streams a Rule Chat turn into an already-created assistant message, testing the proposal against the real sandbox the moment it parses. */
async function streamIntoRuleMessage(
  fieldId: string,
  assistantMessageId: string,
  model: string,
  turns: ClaudeTurn[],
  useGlobalKnowledge: boolean,
): Promise<void> {
  chatControllers.get(assistantMessageId)?.abort();
  const controller = new AbortController();
  chatControllers.set(assistantMessageId, controller);

  const state = useWorkspaceStore.getState();
  const project = state.projects[state.activeProjectId];
  const definition = state.fieldDefinitions[fieldId];
  if (!project || !definition) return;

  const chain = {
    organizationId: project.organizationId,
    projectId: project.id,
    phaseId: project.activePhaseId,
    documentId: project.activeDocumentId,
  };
  const candidates = Object.values(state.fieldValues).filter((v) => v.fieldId === fieldId);
  const effective = resolveField(definition, candidates, chain);
  const availableFields = ruleAvailableFields(state, fieldId);
  const knowledgeContext = useGlobalKnowledge ? resolveGlobalKnowledgeContext(state) : '';
  const system = buildRuleChatSystemPrompt(
    project,
    { key: definition.key, valueText: effective.text },
    availableFields,
    Object.keys(getFunctionScope()),
    knowledgeContext,
  );

  useWorkspaceStore.setState((s) => ({
    chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'pending', text: '' } },
  }));

  try {
    const text = await streamClaude(
      { model, maxTokens: 1024, system, messages: turns },
      {
        onText: (accumulated) => {
          useWorkspaceStore.setState((s) => ({
            chatStreamState: {
              ...s.chatStreamState,
              [assistantMessageId]: { status: 'streaming', text: accumulated },
            },
          }));
        },
      },
      controller.signal,
    );
    useWorkspaceStore.setState((s) => {
      const message = s.messages[assistantMessageId];
      if (!message) return s;
      const proposal = parseRuleProposal(text);
      if (proposal === null) {
        return {
          messages: { ...s.messages, [assistantMessageId]: { ...message, contentType: 'text', content: text } },
          chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'done', text } },
        };
      }
      const { vars, funcs } = ruleVarsAndFuncs(availableFields);
      const content: RuleProposalMessageContent = { ...proposal, testResult: testRuleExpression(proposal.expression, vars, funcs) };
      return {
        messages: { ...s.messages, [assistantMessageId]: { ...message, contentType: 'proposal', content } },
        chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'done', text } },
      };
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return; // cancelled — see cancelTopicMessage
    const message = err instanceof Error ? err.message : 'Claude request failed.';
    useWorkspaceStore.setState((s) => ({
      chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'error', text: '', error: message } },
    }));
  } finally {
    chatControllers.delete(assistantMessageId);
  }
}

/** A rule's computed result coerced to the field's declared type; falls back to text rather than throwing if a "number" field's result isn't numeric. */
function ruleResultToFieldValue(valueType: FieldValueType, raw: string): FieldValue {
  if (valueType === 'number') {
    const n = Number(raw);
    if (!Number.isNaN(n)) return { type: 'number', number: n };
  }
  return { type: 'text', text: raw };
}

/* ------------------------------------------------------------------ */
/* Agent mode (§20)                                                    */
/* ------------------------------------------------------------------ */

/** Cast target for `AgentRun.targetScope`, which is `unknown` at the schema boundary. */
export type AgentRunTargetScope = { kind: AgentScope; documentIds: string[] };

type AgentUndoSnapshot = { documents: WorkspaceState['documents']; fieldValues: WorkspaceState['fieldValues'] };

/** A never-opened document's `editorContent` is `null` — TipTap's `setContent` needs a structurally valid doc, not `null`. */
function editorContentOrEmpty(content: unknown): JSONContent {
  return (content ?? { type: 'doc', content: [{ type: 'paragraph' }] }) as JSONContent;
}

function agentTargetDocuments(state: WorkspaceStore, documentIds: readonly string[]): AgentTargetDocument[] {
  return documentIds
    .map((id) => state.documents[id])
    .filter((d): d is FlowDocument => d !== undefined)
    .map((d) => ({ id: d.id, name: d.name, content: d.editorContent }));
}

function agentTopicContexts(state: WorkspaceStore, topicIds: readonly string[]): AgentTopicContext[] {
  return topicIds
    .map((id) => state.topics[id])
    .filter((t): t is Topic => t !== undefined)
    .map((t) => ({
      id: t.id,
      name: t.name,
      instructions: t.instructions,
      transcript: buildTopicTranscript(
        t.messageIds.map((mid) => state.messages[mid]).filter((m): m is ChatMessage => m !== undefined),
      ),
    }));
}

/** Missing-required-field warnings for the active phase (§20: "missing-value warnings" in the Agent's inspectable scope). */
function agentMissingValueWarnings(state: WorkspaceStore): string[] {
  const project = state.projects[state.activeProjectId];
  const phase = project ? state.phases[project.activePhaseId] : undefined;
  if (!project || !phase) return [];
  const missing = computeMissingRequiredFields(
    Object.values(state.fieldDefinitions),
    state.fieldValues,
    [{ id: phase.id, name: phase.name, order: phase.order }],
    { organizationId: project.organizationId, projectId: project.id },
  );
  return missing.map((m) => `${m.definition.key} (required, ${m.phaseName})`);
}

/** Runs the plan stage (§20 step 5) for a run already created with status 'planning'. */
async function runAgentPlanStage(runId: string, model: string): Promise<void> {
  chatControllers.get(runId)?.abort();
  const controller = new AbortController();
  chatControllers.set(runId, controller);

  const state = useWorkspaceStore.getState();
  const run = state.agentRuns[runId];
  const project = state.projects[state.activeProjectId];
  if (!run || !project) return;

  const targetScope = run.targetScope as AgentRunTargetScope;
  const targetDocuments = agentTargetDocuments(state, targetScope.documentIds);
  const topics = agentTopicContexts(state, run.topicIds);
  const nominalDataSnapshot = liveNominalDataSnapshot(state);
  const knowledgeContext = run.sourceIds.length > 0 ? resolveGlobalKnowledgeContext(state) : '';
  const missingValueWarnings = agentMissingValueWarnings(state);
  const system = buildAgentPlanSystemPrompt(
    project,
    targetScope.kind,
    targetDocuments,
    topics,
    nominalDataSnapshot,
    knowledgeContext,
    missingValueWarnings,
  );

  try {
    const text = await streamClaude(
      { model, maxTokens: 1536, system, messages: [{ role: 'user', content: run.instruction }] },
      { onText: () => {} },
      controller.signal,
    );
    const plan = parseAgentPlan(text);
    useWorkspaceStore.setState((s) => {
      const current = s.agentRuns[runId];
      if (!current) return s;
      return {
        agentRuns: {
          ...s.agentRuns,
          [runId]: plan
            ? { ...current, status: 'awaiting-approval', plan }
            : { ...current, status: 'error', error: `Could not parse a plan from the response:\n${text.slice(0, 500)}` },
        },
      };
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return; // cancelled — see cancelAgentRun
    const message = err instanceof Error ? err.message : 'Claude request failed.';
    useWorkspaceStore.setState((s) => {
      const current = s.agentRuns[runId];
      if (!current) return s;
      return { agentRuns: { ...s.agentRuns, [runId]: { ...current, status: 'error', error: message } } };
    });
  } finally {
    chatControllers.delete(runId);
  }
}

/** Runs the operations stage (§20 step 7) against an already-approved plan. */
async function runAgentOperationsStage(runId: string, model: string): Promise<void> {
  chatControllers.get(runId)?.abort();
  const controller = new AbortController();
  chatControllers.set(runId, controller);

  const state = useWorkspaceStore.getState();
  const run = state.agentRuns[runId];
  const project = state.projects[state.activeProjectId];
  if (!run || !project || run.plan === null || run.plan === undefined) return;

  const targetScope = run.targetScope as AgentRunTargetScope;
  const targetDocuments = agentTargetDocuments(state, targetScope.documentIds);
  const topics = agentTopicContexts(state, run.topicIds);
  const nominalDataSnapshot = liveNominalDataSnapshot(state);
  const knowledgeContext = run.sourceIds.length > 0 ? resolveGlobalKnowledgeContext(state) : '';
  const missingValueWarnings = agentMissingValueWarnings(state);
  const plan = run.plan as AgentPlan;
  const system = buildAgentOperationsSystemPrompt(
    project,
    targetScope.kind,
    targetDocuments,
    topics,
    nominalDataSnapshot,
    knowledgeContext,
    missingValueWarnings,
    plan,
  );

  try {
    const text = await streamClaude(
      { model, maxTokens: 4096, system, messages: [{ role: 'user', content: run.instruction }] },
      { onText: () => {} },
      controller.signal,
    );
    const parsed = parseAgentOperations(text, targetScope.documentIds);
    useWorkspaceStore.setState((s) => {
      const current = s.agentRuns[runId];
      if (!current) return s;
      if (!parsed || parsed.valid.length + parsed.rejected.length === 0) {
        return {
          agentRuns: {
            ...s.agentRuns,
            [runId]: { ...current, status: 'error', error: `Could not parse operations from the response:\n${text.slice(0, 500)}` },
          },
        };
      }
      return {
        agentRuns: {
          ...s.agentRuns,
          [runId]: { ...current, status: 'ready', proposedOperations: parsed.valid, rejectedOperations: parsed.rejected },
        },
      };
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return; // cancelled — see cancelAgentRun
    const message = err instanceof Error ? err.message : 'Claude request failed.';
    useWorkspaceStore.setState((s) => {
      const current = s.agentRuns[runId];
      if (!current) return s;
      return { agentRuns: { ...s.agentRuns, [runId]: { ...current, status: 'error', error: message } } };
    });
  } finally {
    chatControllers.delete(runId);
  }
}

/** One paragraph per blank-line-separated block. */
function textToParagraphs(text: string): JSONContent[] {
  return text.split(/\n{2,}/).map((block) => ({
    type: 'paragraph',
    content: block.trim() === '' ? [] : [{ type: 'text', text: block.replace(/\s+/g, ' ').trim() }],
  }));
}

/** A real TipTap table node — header row from `rows[0]`, matching Table Node's schema. */
function tableRowsToTableNode(rows: string[][]): JSONContent[] {
  return [
    {
      type: 'table',
      content: rows.map((row, rowIndex) => ({
        type: 'tableRow',
        content: row.map((cell) => ({
          type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
          content: [{ type: 'paragraph', content: cell.trim() === '' ? [] : [{ type: 'text', text: cell }] }],
        })),
      })),
    },
  ];
}

/** What a message would insert as, or `null` when there's nothing insertable (§16: "must remain a real editable table, not flattened text"). */
function messageToEditorContent(message: ChatMessage): JSONContent[] | null {
  if (message.contentType === 'table') {
    const content = message.content as Partial<TableMessageContent> | undefined;
    if (!content || !Array.isArray(content.rows) || content.rows.length === 0) return null;
    return tableRowsToTableNode(content.rows);
  }
  if (message.contentType === 'text' && typeof message.content === 'string') {
    const text = message.content.trim();
    return text === '' ? null : textToParagraphs(text);
  }
  return null;
}

/** The preceding user turn's text, if any — the "prompt" a linked block's provenance carries. */
function precedingPrompt(state: WorkspaceStore, topic: Topic, messageId: string): string {
  const index = topic.messageIds.indexOf(messageId);
  if (index <= 0) return '';
  const prior = state.messages[topic.messageIds[index - 1]];
  return prior && prior.role === 'user' && typeof prior.content === 'string' ? prior.content : '';
}

/** Streams a Claude turn into an already-created assistant message, in place. */
async function streamIntoMessage(
  topicId: string,
  assistantMessageId: string,
  model: string,
  turns: ClaudeTurn[],
  outputFormat: TopicChatOutputFormat,
  useGlobalKnowledge: boolean,
): Promise<void> {
  chatControllers.get(assistantMessageId)?.abort();
  const controller = new AbortController();
  chatControllers.set(assistantMessageId, controller);

  const state = useWorkspaceStore.getState();
  const topic = state.topics[topicId];
  const project = state.projects[state.activeProjectId];
  if (!topic || !project) return;

  const knowledgeContext = useGlobalKnowledge ? resolveGlobalKnowledgeContext(state) : '';
  const system = buildTopicChatSystemPrompt(topic, project, outputFormat, knowledgeContext);
  useWorkspaceStore.setState((s) => ({
    chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'pending', text: '' } },
  }));

  try {
    const text = await streamClaude(
      { model, maxTokens: 2048, system, messages: turns },
      {
        onText: (accumulated) => {
          useWorkspaceStore.setState((s) => ({
            chatStreamState: {
              ...s.chatStreamState,
              [assistantMessageId]: { status: 'streaming', text: accumulated },
            },
          }));
        },
      },
      controller.signal,
    );
    useWorkspaceStore.setState((s) => {
      const message = s.messages[assistantMessageId];
      if (!message) return s;
      // A table request that didn't parse falls back to showing the raw text
      // rather than failing silently — the model may have added stray prose.
      const table = outputFormat === 'table' ? parseTableResponse(text) : null;
      const updated: ChatMessage =
        table !== null ? { ...message, contentType: 'table', content: table } : { ...message, contentType: 'text', content: text };
      return {
        messages: { ...s.messages, [assistantMessageId]: updated },
        chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'done', text } },
      };
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return; // cancelled — see cancelTopicMessage
    const message = err instanceof Error ? err.message : 'Claude request failed.';
    useWorkspaceStore.setState((s) => ({
      chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'error', text: '', error: message } },
    }));
  } finally {
    chatControllers.delete(assistantMessageId);
  }
}

/**
 * Fetches a webpage source's readable text through the Phase 1 proxy
 * (`/api/fetch-url` — same server route the old Weblink Node used, bypassing
 * browser CORS). Status/error are shown per source (§21: "show source status
 * and errors"), never thrown past this function.
 */
async function fetchWebpageKnowledgeSource(sourceId: string, url: string): Promise<void> {
  useWorkspaceStore.setState((s) => {
    const source = s.knowledgeSources[sourceId];
    if (!source) return s;
    return { knowledgeSources: { ...s.knowledgeSources, [sourceId]: { ...source, status: 'loading', error: undefined } } };
  });
  try {
    const res = await fetch(`/api/fetch-url?url=${encodeURIComponent(url)}`);
    const body = (await res.json().catch(() => ({}))) as { title?: unknown; text?: unknown; error?: unknown };
    if (!res.ok) {
      throw new Error(typeof body.error === 'string' ? body.error : `HTTP ${res.status}`);
    }
    const text = typeof body.text === 'string' ? body.text : '';
    useWorkspaceStore.setState((s) => {
      const source = s.knowledgeSources[sourceId];
      if (!source) return s;
      return {
        knowledgeSources: {
          ...s.knowledgeSources,
          [sourceId]: {
            ...source,
            status: 'ready',
            content: text,
            name: source.name.trim() !== '' ? source.name : typeof body.title === 'string' && body.title.trim() !== '' ? body.title : url,
          },
        },
      };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Fetch failed.';
    useWorkspaceStore.setState((s) => {
      const source = s.knowledgeSources[sourceId];
      if (!source) return s;
      return { knowledgeSources: { ...s.knowledgeSources, [sourceId]: { ...source, status: 'error', error: message } } };
    });
  }
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export const useWorkspaceStore = create<WorkspaceStore>()((set, get) => ({
  ...loadInitialWorkspace(),
  chatStreamState: {},
  activeEditor: null,

  /* ---------------- selection ---------------- */

  setActivePhase(phaseId) {
    set((s) => {
      const phase = s.phases[phaseId];
      const project = s.projects[s.activeProjectId];
      if (!phase || !project) return s;
      // Selecting a phase moves to its first document so the centre is never blank.
      const firstDoc = phase.documentIds[0] ?? project.activeDocumentId;
      return {
        projects: {
          ...s.projects,
          [project.id]: { ...project, activePhaseId: phaseId, activeDocumentId: firstDoc },
        },
      };
    });
  },

  setActiveDocument(documentId) {
    set((s) => {
      const doc = s.documents[documentId];
      const project = s.projects[s.activeProjectId];
      if (!doc || !project) return s;
      return {
        projects: {
          ...s.projects,
          [project.id]: { ...project, activePhaseId: doc.phaseId, activeDocumentId: documentId },
        },
        // A topic belongs to a document; clear the selection when the doc changes.
        activeTopicId: null,
      };
    });
  },

  setRightTab(tab) {
    set({ activeRightTab: tab });
  },

  setActiveTopic(topicId) {
    set({ activeTopicId: topicId });
  },

  stepDocument(delta) {
    const state = get();
    const all = flattenDocuments(state);
    if (all.length === 0) return;
    const project = state.projects[state.activeProjectId];
    const index = all.findIndex((d) => d.id === project?.activeDocumentId);
    const nextIndex = Math.max(0, Math.min(all.length - 1, (index === -1 ? 0 : index) + delta));
    get().setActiveDocument(all[nextIndex].id);
  },

  /* ---------------- project ---------------- */

  renameProject(name) {
    const trimmed = name.trim();
    if (trimmed === '') return;
    set((s) => {
      const project = s.projects[s.activeProjectId];
      if (!project) return s;
      return { projects: { ...s.projects, [project.id]: { ...project, name: trimmed } } };
    });
  },

  setProjectAiInstructions(text) {
    set((s) => {
      const project = s.projects[s.activeProjectId];
      if (!project) return s;
      const now = new Date().toISOString();
      return {
        projects: {
          ...s.projects,
          [project.id]: {
            ...project,
            aiInstructionsPrevious: project.aiInstructions,
            aiInstructions: text,
            aiInstructionsUpdatedAt: now,
          },
        },
      };
    });
  },

  setProjectAiInstructionsEnabled(enabled) {
    set((s) => {
      const project = s.projects[s.activeProjectId];
      if (!project) return s;
      return {
        projects: { ...s.projects, [project.id]: { ...project, aiInstructionsEnabled: enabled } },
      };
    });
  },

  restorePreviousProjectAiInstructions() {
    set((s) => {
      const project = s.projects[s.activeProjectId];
      if (!project || project.aiInstructionsPrevious === undefined) return s;
      const now = new Date().toISOString();
      return {
        projects: {
          ...s.projects,
          [project.id]: {
            ...project,
            aiInstructions: project.aiInstructionsPrevious,
            aiInstructionsPrevious: project.aiInstructions,
            aiInstructionsUpdatedAt: now,
          },
        },
      };
    });
  },

  /* ---------------- phases ---------------- */

  addPhase(name) {
    const state = get();
    const project = state.projects[state.activeProjectId];
    if (!project) return '';
    const taken = project.phaseIds.map((id) => state.phases[id]?.name ?? '');
    const phase = createPhase(
      project.id,
      uniqueName((name ?? '').trim() || 'New Phase', taken),
      project.phaseIds.length,
    );
    // A phase with no document would render an empty centre — seed one.
    const doc = createDocument(phase.id, 'Document 1', 0);
    phase.documentIds = [doc.id];

    set((s) => ({
      phases: { ...s.phases, [phase.id]: phase },
      documents: { ...s.documents, [doc.id]: doc },
      projects: {
        ...s.projects,
        [project.id]: {
          ...project,
          phaseIds: [...project.phaseIds, phase.id],
          activePhaseId: phase.id,
          activeDocumentId: doc.id,
        },
      },
    }));
    return phase.id;
  },

  renamePhase(phaseId, name) {
    const trimmed = name.trim();
    if (trimmed === '') return;
    set((s) => {
      const phase = s.phases[phaseId];
      if (!phase) return s;
      return { phases: { ...s.phases, [phaseId]: { ...phase, name: trimmed } } };
    });
  },

  duplicatePhase(phaseId) {
    const state = get();
    const source = state.phases[phaseId];
    const project = state.projects[state.activeProjectId];
    if (!source || !project) return;

    const taken = project.phaseIds.map((id) => state.phases[id]?.name ?? '');
    const clone = createPhase(project.id, uniqueName(`${source.name} copy`, taken), project.phaseIds.length);
    const clonedDocs = orderedDocuments(state, phaseId).map((doc, index) => {
      const copy = createDocument(clone.id, doc.name, index);
      copy.editorContent = doc.editorContent;
      copy.legacyTemplate = doc.legacyTemplate;
      copy.filenamePattern = doc.filenamePattern;
      copy.settings = { ...doc.settings, margins: { ...doc.settings.margins } };
      return copy;
    });
    clone.documentIds = clonedDocs.map((d) => d.id);

    set((s) => ({
      phases: { ...s.phases, [clone.id]: clone },
      documents: { ...s.documents, ...Object.fromEntries(clonedDocs.map((d) => [d.id, d])) },
      projects: {
        ...s.projects,
        [project.id]: { ...project, phaseIds: [...project.phaseIds, clone.id] },
      },
    }));
  },

  reorderPhase(phaseId, toIndex) {
    set((s) => {
      const project = s.projects[s.activeProjectId];
      if (!project) return s;
      const from = project.phaseIds.indexOf(phaseId);
      if (from === -1) return s;
      const phaseIds = moveInArray(project.phaseIds, from, toIndex);
      const phases = { ...s.phases };
      phaseIds.forEach((id, index) => {
        const p = phases[id];
        if (p) phases[id] = { ...p, order: index };
      });
      return { projects: { ...s.projects, [project.id]: { ...project, phaseIds } }, phases };
    });
  },

  deletePhase(phaseId) {
    set((s) => {
      const project = s.projects[s.activeProjectId];
      const phase = s.phases[phaseId];
      if (!project || !phase) return s;
      // Spec §5: never leave the project without a phase.
      if (project.phaseIds.length <= 1) return s;

      const phases = { ...s.phases };
      delete phases[phaseId];
      const documents = { ...s.documents };
      const topics = { ...s.topics };
      for (const docId of phase.documentIds) {
        delete documents[docId];
        for (const [tid, topic] of Object.entries(topics)) {
          const remaining = topic.documentIds.filter((id) => id !== docId);
          if (remaining.length === 0) delete topics[tid];
          else topics[tid] = { ...topic, documentIds: remaining };
        }
      }

      const phaseIds = project.phaseIds.filter((id) => id !== phaseId);
      const nextPhase = phases[phaseIds[0]];
      const nextDocId = nextPhase?.documentIds[0] ?? '';
      return {
        phases,
        documents,
        topics,
        projects: {
          ...s.projects,
          [project.id]: {
            ...project,
            phaseIds,
            activePhaseId: nextPhase?.id ?? '',
            activeDocumentId: nextDocId,
          },
        },
        activeTopicId: null,
      };
    });
  },

  /* ---------------- documents ---------------- */

  addDocument(phaseId, name) {
    const state = get();
    const phase = state.phases[phaseId];
    const project = state.projects[state.activeProjectId];
    if (!phase || !project) return '';
    const taken = phase.documentIds.map((id) => state.documents[id]?.name ?? '');
    const doc = createDocument(
      phaseId,
      uniqueName((name ?? '').trim() || 'New Document', taken),
      phase.documentIds.length,
    );

    set((s) => ({
      documents: { ...s.documents, [doc.id]: doc },
      phases: { ...s.phases, [phaseId]: { ...phase, documentIds: [...phase.documentIds, doc.id] } },
      projects: {
        ...s.projects,
        [project.id]: { ...project, activePhaseId: phaseId, activeDocumentId: doc.id },
      },
      activeTopicId: null,
    }));
    return doc.id;
  },

  renameDocument(documentId, name) {
    const trimmed = name.trim();
    if (trimmed === '') return;
    set((s) => {
      const doc = s.documents[documentId];
      if (!doc) return s;
      return { documents: { ...s.documents, [documentId]: touch({ ...doc, name: trimmed }) } };
    });
  },

  duplicateDocument(documentId) {
    const state = get();
    const source = state.documents[documentId];
    if (!source) return;
    const phase = state.phases[source.phaseId];
    if (!phase) return;

    const taken = phase.documentIds.map((id) => state.documents[id]?.name ?? '');
    const copy = createDocument(source.phaseId, uniqueName(`${source.name} copy`, taken), phase.documentIds.length);
    copy.editorContent = source.editorContent;
    copy.legacyTemplate = source.legacyTemplate;
    copy.filenamePattern = source.filenamePattern;
    copy.settings = { ...source.settings, margins: { ...source.settings.margins } };

    const at = phase.documentIds.indexOf(documentId);
    const documentIds = [...phase.documentIds];
    documentIds.splice(at + 1, 0, copy.id);

    set((s) => ({
      documents: { ...s.documents, [copy.id]: copy },
      phases: { ...s.phases, [phase.id]: { ...phase, documentIds } },
    }));
  },

  reorderDocument(documentId, toIndex) {
    set((s) => {
      const doc = s.documents[documentId];
      if (!doc) return s;
      const phase = s.phases[doc.phaseId];
      if (!phase) return s;
      const from = phase.documentIds.indexOf(documentId);
      if (from === -1) return s;
      const documentIds = moveInArray(phase.documentIds, from, toIndex);
      const documents = { ...s.documents };
      documentIds.forEach((id, index) => {
        const d = documents[id];
        if (d) documents[id] = { ...d, order: index };
      });
      return { phases: { ...s.phases, [phase.id]: { ...phase, documentIds } }, documents };
    });
  },

  moveDocumentToPhase(documentId, phaseId) {
    set((s) => {
      const doc = s.documents[documentId];
      const target = s.phases[phaseId];
      const source = doc ? s.phases[doc.phaseId] : undefined;
      if (!doc || !target || !source || source.id === target.id) return s;
      // Never strand the source phase without a document.
      if (source.documentIds.length <= 1) return s;
      return {
        phases: {
          ...s.phases,
          [source.id]: { ...source, documentIds: source.documentIds.filter((id) => id !== documentId) },
          [target.id]: { ...target, documentIds: [...target.documentIds, documentId] },
        },
        documents: { ...s.documents, [documentId]: touch({ ...doc, phaseId }) },
      };
    });
  },

  deleteDocument(documentId) {
    set((s) => {
      const doc = s.documents[documentId];
      const project = s.projects[s.activeProjectId];
      if (!doc || !project) return s;
      const phase = s.phases[doc.phaseId];
      if (!phase) return s;
      // Spec §5: never leave a phase without a document.
      if (phase.documentIds.length <= 1) return s;

      const documents = { ...s.documents };
      delete documents[documentId];

      const topics = { ...s.topics };
      for (const [tid, topic] of Object.entries(topics)) {
        const remaining = topic.documentIds.filter((id) => id !== documentId);
        if (remaining.length === 0) delete topics[tid];
        else topics[tid] = { ...topic, documentIds: remaining };
      }

      const documentIds = phase.documentIds.filter((id) => id !== documentId);
      const nextActive =
        project.activeDocumentId === documentId ? documentIds[0] : project.activeDocumentId;

      return {
        documents,
        topics,
        phases: { ...s.phases, [phase.id]: { ...phase, documentIds } },
        projects: { ...s.projects, [project.id]: { ...project, activeDocumentId: nextActive } },
        activeTopicId: null,
      };
    });
  },

  updateDocumentContent(documentId, editorContent) {
    set((s) => {
      const doc = s.documents[documentId];
      if (!doc) return s;
      return { documents: { ...s.documents, [documentId]: touch({ ...doc, editorContent }) } };
    });
  },

  updateDocumentSettings(documentId, patch) {
    set((s) => {
      const doc = s.documents[documentId];
      if (!doc) return s;
      const settings = {
        ...doc.settings,
        ...patch,
        margins: patch.margins ? { ...doc.settings.margins, ...patch.margins } : doc.settings.margins,
      };
      return { documents: { ...s.documents, [documentId]: touch({ ...doc, settings }) } };
    });
  },

  /* ---------------- topics ---------------- */

  addTopic(documentId, name) {
    const state = get();
    const doc = state.documents[documentId];
    const project = state.projects[state.activeProjectId];
    if (!doc || !project) return '';
    const existing = doc.topicIds
      .map((id) => state.topics[id])
      .filter((t): t is Topic => t !== undefined);
    const topic: Topic = {
      id: `topic-${newId()}`,
      projectId: project.id,
      documentIds: [documentId],
      name: uniqueName((name ?? '').trim() || 'New Topic', existing.map((t) => t.name)),
      instructions: '',
      localKnowledgeSourceIds: [],
      messageIds: [],
      order: existing.length,
      shared: false,
    };
    set((s) => ({
      topics: { ...s.topics, [topic.id]: topic },
      documents: { ...s.documents, [documentId]: { ...doc, topicIds: [...doc.topicIds, topic.id] } },
    }));
    return topic.id;
  },

  renameTopic(topicId, name) {
    const trimmed = name.trim();
    if (trimmed === '') return;
    set((s) => {
      const topic = s.topics[topicId];
      if (!topic) return s;
      return { topics: { ...s.topics, [topicId]: { ...topic, name: trimmed } } };
    });
  },

  setTopicInstructions(topicId, instructions) {
    set((s) => {
      const topic = s.topics[topicId];
      if (!topic) return s;
      return { topics: { ...s.topics, [topicId]: { ...topic, instructions } } };
    });
  },

  duplicateTopic(topicId) {
    const state = get();
    const source = state.topics[topicId];
    if (!source) return;
    const documentId = source.documentIds[0];
    const doc = documentId ? state.documents[documentId] : undefined;
    if (!doc) return;

    const existing = doc.topicIds.map((id) => state.topics[id]?.name ?? '');
    const clone: Topic = {
      ...source,
      id: `topic-${newId()}`,
      name: uniqueName(`${source.name} copy`, existing),
      // A duplicate starts its own conversation.
      messageIds: [],
      documentIds: [documentId],
      shared: false,
      order: doc.topicIds.length,
    };
    const at = doc.topicIds.indexOf(topicId);
    const topicIds = [...doc.topicIds];
    topicIds.splice(at + 1, 0, clone.id);

    set((s) => ({
      topics: { ...s.topics, [clone.id]: clone },
      documents: { ...s.documents, [doc.id]: { ...doc, topicIds } },
    }));
  },

  reorderTopic(topicId, toIndex) {
    set((s) => {
      const topic = s.topics[topicId];
      const documentId = topic?.documentIds[0];
      const doc = documentId ? s.documents[documentId] : undefined;
      if (!topic || !doc) return s;
      const from = doc.topicIds.indexOf(topicId);
      if (from === -1) return s;
      const topicIds = moveInArray(doc.topicIds, from, toIndex);
      const topics = { ...s.topics };
      topicIds.forEach((id, index) => {
        const t = topics[id];
        if (t) topics[id] = { ...t, order: index };
      });
      // Reordering topics must not disturb document order (spec §Task D.3).
      return { documents: { ...s.documents, [doc.id]: { ...doc, topicIds } }, topics };
    });
  },

  deleteTopic(topicId) {
    set((s) => {
      const topic = s.topics[topicId];
      if (!topic) return s;
      const topics = { ...s.topics };
      delete topics[topicId];
      const documents = { ...s.documents };
      for (const documentId of topic.documentIds) {
        const doc = documents[documentId];
        if (doc) documents[documentId] = { ...doc, topicIds: doc.topicIds.filter((id) => id !== topicId) };
      }
      return {
        topics,
        documents,
        activeTopicId: s.activeTopicId === topicId ? null : s.activeTopicId,
      };
    });
  },

  /* ---------------- nominal data field definitions ---------------- */

  addFieldDefinition(input) {
    const state = get();
    const key = input.key.trim();
    if (key === '') return '';
    const scopeType = input.scopeType ?? 'project';
    // Duplicate-key validation (brief §12): a key must be unique among fields
    // authored at the same scope type, so `{{key}}` resolution stays unambiguous.
    const duplicate = Object.values(state.fieldDefinitions).some(
      (d) => d.key === key && d.scopeType === scopeType,
    );
    if (duplicate) return '';

    const siblingCount = Object.values(state.fieldDefinitions).filter(
      (d) => d.sectionKey === input.sectionKey,
    ).length;
    const definition: FieldDefinition = {
      id: `field-${newId()}`,
      packId: '', // user-created, not pack-supplied
      key,
      sectionKey: input.sectionKey,
      order: siblingCount,
      valueType: input.valueType ?? 'text',
      scopeType,
      required: input.required ?? false,
      namespace: input.namespace,
      ruleIds: [],
      isDeadline: input.isDeadline,
      deadlineKind: input.deadlineKind,
    };
    set((s) => ({ fieldDefinitions: { ...s.fieldDefinitions, [definition.id]: definition } }));
    return definition.id;
  },

  renameFieldDefinitionKey(fieldId, key) {
    const trimmed = key.trim();
    if (trimmed === '') return;
    set((s) => {
      const definition = s.fieldDefinitions[fieldId];
      if (!definition) return s;
      const duplicate = Object.values(s.fieldDefinitions).some(
        (d) => d.id !== fieldId && d.key === trimmed && d.scopeType === definition.scopeType,
      );
      if (duplicate) return s;
      return {
        fieldDefinitions: { ...s.fieldDefinitions, [fieldId]: { ...definition, key: trimmed } },
      };
    });
  },

  deleteFieldDefinition(fieldId) {
    set((s) => {
      if (!s.fieldDefinitions[fieldId]) return s;
      const fieldDefinitions = { ...s.fieldDefinitions };
      delete fieldDefinitions[fieldId];
      // A value with no definition behind it is orphaned data, not a record
      // worth keeping — drop it along with the field it belonged to.
      const fieldValues = Object.fromEntries(
        Object.entries(s.fieldValues).filter(([, v]) => v.fieldId !== fieldId),
      );
      return { fieldDefinitions, fieldValues };
    });
  },

  reorderFieldDefinition(fieldId, toIndex) {
    set((s) => {
      const definition = s.fieldDefinitions[fieldId];
      if (!definition) return s;
      const siblings = Object.values(s.fieldDefinitions)
        .filter((d) => d.sectionKey === definition.sectionKey)
        .sort((a, b) => a.order - b.order);
      const from = siblings.findIndex((d) => d.id === fieldId);
      if (from === -1) return s;
      const reordered = moveInArray(siblings, from, toIndex);
      const fieldDefinitions = { ...s.fieldDefinitions };
      reordered.forEach((d, index) => {
        fieldDefinitions[d.id] = { ...d, order: index };
      });
      return { fieldDefinitions };
    });
  },

  moveFieldDefinitionToSection(fieldId, sectionKey) {
    set((s) => {
      const definition = s.fieldDefinitions[fieldId];
      if (!definition || definition.sectionKey === sectionKey) return s;
      const destinationCount = Object.values(s.fieldDefinitions).filter((d) => d.sectionKey === sectionKey).length;
      return {
        fieldDefinitions: {
          ...s.fieldDefinitions,
          [fieldId]: { ...definition, sectionKey, order: destinationCount },
        },
      };
    });
  },

  setImageFieldValue(fieldId, scope, upload, options) {
    const now = new Date().toISOString();
    const asset: Asset = {
      id: upload.assetId,
      fileName: upload.fileName,
      mimeType: upload.mimeType,
      byteSize: upload.byteSize,
      width: upload.width,
      height: upload.height,
      contentHash: upload.contentHash,
      revision: 1,
      uploadedAt: now,
      uploadedByUserId: get().localUser.id,
    };
    set((s) => ({ assets: { ...s.assets, [asset.id]: asset } }));
    get().setFieldValue(fieldId, scope, {
      type: 'image',
      image: {
        assetId: upload.assetId,
        fileName: upload.fileName,
        mimeType: upload.mimeType,
        width: upload.width,
        height: upload.height,
        altText: options?.altText,
        caption: options?.caption,
      },
    });
  },

  /* ---------------- nominal data values ---------------- */

  setFieldValue(fieldId, scope, value) {
    set((s) => {
      const now = new Date().toISOString();
      const existing = findScopedValue(s.fieldValues, fieldId, scope);

      const updated: ScopedFieldValue = existing
        ? correctValue(existing, value, now, s.localUser.id)
        : createManualValue({ ...scope, fieldId }, value, now, s.localUser.id);

      // §2: anything computed from this field has not been recomputed yet, so
      // it goes back to needs_review rather than continuing to look settled.
      const { values } = invalidateDependents(
        { ...s.fieldValues, [updated.id]: updated },
        [fieldId],
        now,
      );
      return { fieldValues: values };
    });
  },

  recordExtractedValue(fieldId, scope, value, extraction) {
    set((s) => {
      const now = new Date().toISOString();
      const existing = findScopedValue(s.fieldValues, fieldId, scope);
      const created = createExtractedValue({ ...scope, fieldId }, value, extraction, now);

      // Re-extracting over an existing value keeps that value's identity and
      // its history — the previous record must not be dropped (AC 3).
      const updated: ScopedFieldValue = existing
        ? {
            ...existing,
            value,
            status: created.status,
            approval: created.approval,
            sourceHistory: [...existing.sourceHistory, created.sourceHistory[0]],
            updatedAt: now,
          }
        : created;

      const { values } = invalidateDependents(
        { ...s.fieldValues, [updated.id]: updated },
        [fieldId],
        now,
      );
      return { fieldValues: values };
    });
  },

  confirmFieldValue(valueId) {
    set((s) => {
      const value = s.fieldValues[valueId];
      if (!value) return s;
      const next = confirmValue(value, new Date().toISOString(), s.localUser.id);
      return { fieldValues: { ...s.fieldValues, [valueId]: next } };
    });
  },

  approveFieldValue(valueId, note) {
    set((s) => {
      const value = s.fieldValues[valueId];
      if (!value) return s;
      const next = approveValue(value, new Date().toISOString(), s.localUser.id, note);
      return { fieldValues: { ...s.fieldValues, [valueId]: next } };
    });
  },

  revokeFieldApproval(valueId) {
    set((s) => {
      const value = s.fieldValues[valueId];
      if (!value) return s;
      return {
        fieldValues: { ...s.fieldValues, [valueId]: revokeApproval(value, new Date().toISOString()) },
      };
    });
  },

  markAssetReplaced(assetId) {
    const now = new Date().toISOString();
    const { values, affectedIds } = markValuesStaleForAsset(get().fieldValues, assetId, now);
    if (affectedIds.length > 0) set({ fieldValues: values });
    return affectedIds;
  },

  /* ---------------- topic chat ---------------- */

  setActiveEditor(editor) {
    set({ activeEditor: editor });
  },

  sendTopicMessage(topicId, promptText, model, outputFormat = 'text', useGlobalKnowledge = false) {
    const trimmed = promptText.trim();
    if (trimmed === '') return;
    const state = get();
    const topic = state.topics[topicId];
    if (!topic) return;
    const now = new Date().toISOString();

    const userMessage: ChatMessage = {
      id: `msg-${newId()}`,
      scopeType: 'topic',
      scopeId: topicId,
      role: 'user',
      contentType: 'text',
      content: trimmed,
      createdAt: now,
    };
    const assistantMessage: ChatMessage = {
      id: `msg-${newId()}`,
      scopeType: 'topic',
      scopeId: topicId,
      role: 'assistant',
      contentType: 'text',
      content: '',
      // outputFormat/useGlobalKnowledge ride along so regenerate can replay them later.
      provenance: { model, createdAt: now, outputFormat, useGlobalKnowledge },
      createdAt: now,
    };

    const historyBefore = topic.messageIds
      .map((id) => state.messages[id])
      .filter((m): m is ChatMessage => m !== undefined);
    const turns = buildTopicChatTurns(historyBefore, trimmed);

    set((s) => ({
      messages: { ...s.messages, [userMessage.id]: userMessage, [assistantMessage.id]: assistantMessage },
      topics: {
        ...s.topics,
        [topicId]: { ...topic, messageIds: [...topic.messageIds, userMessage.id, assistantMessage.id] },
      },
    }));

    void streamIntoMessage(topicId, assistantMessage.id, model, turns, outputFormat, useGlobalKnowledge);
  },

  regenerateTopicMessage(assistantMessageId) {
    const state = get();
    const assistantMessage = state.messages[assistantMessageId];
    if (!assistantMessage || assistantMessage.role !== 'assistant') return;
    const topic = state.topics[assistantMessage.scopeId];
    if (!topic) return;

    const index = topic.messageIds.indexOf(assistantMessageId);
    if (index <= 0) return; // no preceding turn to replay
    const priorUserId = topic.messageIds[index - 1];
    const priorUser = state.messages[priorUserId];
    if (!priorUser || priorUser.role !== 'user' || typeof priorUser.content !== 'string') return;

    // Everything before the prompt being replayed — the prompt itself is
    // passed separately as `nextPrompt` so it isn't duplicated in history.
    const historyBeforePrompt = topic.messageIds
      .slice(0, index - 1)
      .map((id) => state.messages[id])
      .filter((m): m is ChatMessage => m !== undefined);
    const turns = buildTopicChatTurns(historyBeforePrompt, priorUser.content);

    // Clear the old answer immediately (and its contentType, in case it was a
    // table) so the UI reads as regenerating, not stuck on the old shape.
    set((s) => ({
      messages: { ...s.messages, [assistantMessageId]: { ...assistantMessage, contentType: 'text', content: '' } },
    }));

    void streamIntoMessage(
      topic.id,
      assistantMessageId,
      modelFromProvenance(assistantMessage.provenance),
      turns,
      outputFormatFromProvenance(assistantMessage.provenance),
      globalKnowledgeFromProvenance(assistantMessage.provenance),
    );
  },

  cancelTopicMessage(assistantMessageId) {
    chatControllers.get(assistantMessageId)?.abort();
    chatControllers.delete(assistantMessageId);
    set((s) => {
      const message = s.messages[assistantMessageId];
      const partial = s.chatStreamState[assistantMessageId]?.text ?? '';
      if (!message) return s;
      // A user-cancelled partial reply is a valid (if short) answer, not an
      // error — the text that streamed before Stop stays as the message.
      return {
        messages: { ...s.messages, [assistantMessageId]: { ...message, content: partial } },
        chatStreamState: { ...s.chatStreamState, [assistantMessageId]: { status: 'done', text: partial } },
      };
    });
  },

  insertTopicMessageIntoDocument(messageId) {
    const state = get();
    const message = state.messages[messageId];
    const editor = state.activeEditor;
    if (!message || !editor || editor.isDestroyed) return;
    const content = messageToEditorContent(message);
    if (content === null) return;
    // "Insert as editable copy" (§16) — real content (paragraphs or a real
    // table), no provenance wrapper.
    editor.chain().focus().insertContent(content).run();
  },

  insertTopicMessageAtPosition(messageId, pos) {
    const state = get();
    const message = state.messages[messageId];
    const editor = state.activeEditor;
    if (!message || !editor || editor.isDestroyed) return;
    const content = messageToEditorContent(message);
    if (content === null) return;
    // Drag-and-drop (§16 "drag into active document") drops as an editable
    // copy at the pointer's position, not the cursor's — the whole point of
    // dragging is choosing where it lands. Linked insertion stays a
    // deliberate button choice rather than something a drop implies.
    editor.chain().focus().insertContentAt(pos, content).run();
  },

  insertTopicMessageAsLinkedContent(messageId) {
    const state = get();
    const message = state.messages[messageId];
    const editor = state.activeEditor;
    if (!message || !editor || editor.isDestroyed) return;
    const content = messageToEditorContent(message);
    if (content === null) return;
    const topic = state.topics[message.scopeId];
    if (!topic) return;

    // "Insert as linked content" (§16) — same content, wrapped with the
    // provenance a reader can inspect: which topic, what prompt produced it,
    // which model, and when.
    editor
      .chain()
      .focus()
      .insertResponseBlock(
        {
          topicId: topic.id,
          responseId: messageId,
          prompt: precedingPrompt(state, topic, messageId),
          createdAt: message.createdAt,
          model: modelFromProvenance(message.provenance),
        },
        content,
      )
      .run();
  },

  setTableMessageRows(messageId, rows) {
    set((s) => {
      const message = s.messages[messageId];
      if (!message || message.contentType !== 'table') return s;
      const content: TableMessageContent = { rows };
      return { messages: { ...s.messages, [messageId]: { ...message, content } } };
    });
  },

  /* ---------------- Global Knowledge ---------------- */

  addKnowledgeSource(input) {
    const state = get();
    const project = state.projects[state.activeProjectId];
    if (!project) return '';
    if (input.scope === 'topic' && (!input.topicId || !state.topics[input.topicId])) return '';

    // A webpage source with no name leaves it blank so the fetch can fill in
    // the page's real title — defaulting to the URL here would make that
    // fallback in fetchWebpageKnowledgeSource() unreachable (name is never
    // "empty" by the time the fetch resolves).
    const name = input.name.trim() || (input.type === 'webpage' ? '' : input.reference);
    const source: KnowledgeSource = {
      id: `ks-${newId()}`,
      projectId: project.id,
      type: input.type,
      name,
      reference: input.reference,
      content: input.content,
      scope: input.scope,
      status: input.type === 'webpage' ? 'idle' : 'ready',
      enabled: true,
    };

    set((s) => {
      const knowledgeSources = { ...s.knowledgeSources, [source.id]: source };
      if (input.scope === 'global') {
        return {
          knowledgeSources,
          projects: {
            ...s.projects,
            [project.id]: { ...project, globalKnowledgeSourceIds: [...project.globalKnowledgeSourceIds, source.id] },
          },
        };
      }
      const topic = s.topics[input.topicId as string];
      if (!topic) return { knowledgeSources };
      return {
        knowledgeSources,
        topics: {
          ...s.topics,
          [topic.id]: { ...topic, localKnowledgeSourceIds: [...topic.localKnowledgeSourceIds, source.id] },
        },
      };
    });

    if (input.type === 'webpage') void fetchWebpageKnowledgeSource(source.id, input.reference);
    return source.id;
  },

  toggleKnowledgeSourceEnabled(id) {
    set((s) => {
      const source = s.knowledgeSources[id];
      if (!source) return s;
      return { knowledgeSources: { ...s.knowledgeSources, [id]: { ...source, enabled: !source.enabled } } };
    });
  },

  refetchKnowledgeSource(id) {
    const source = get().knowledgeSources[id];
    if (!source || source.type !== 'webpage') return;
    void fetchWebpageKnowledgeSource(id, source.reference);
  },

  removeKnowledgeSource(id) {
    set((s) => {
      if (!s.knowledgeSources[id]) return s;
      const knowledgeSources = { ...s.knowledgeSources };
      delete knowledgeSources[id];

      const projects = { ...s.projects };
      for (const [projectId, proj] of Object.entries(projects)) {
        if (proj.globalKnowledgeSourceIds.includes(id)) {
          projects[projectId] = {
            ...proj,
            globalKnowledgeSourceIds: proj.globalKnowledgeSourceIds.filter((sourceId) => sourceId !== id),
          };
        }
      }
      const topics = { ...s.topics };
      for (const [topicId, topic] of Object.entries(topics)) {
        if (topic.localKnowledgeSourceIds.includes(id)) {
          topics[topicId] = {
            ...topic,
            localKnowledgeSourceIds: topic.localKnowledgeSourceIds.filter((sourceId) => sourceId !== id),
          };
        }
      }
      return { knowledgeSources, projects, topics };
    });
  },

  /* ---------------- Nominal Data Chat ---------------- */

  sendNominalDataChatMessage(promptText, model, proposeMode = false, useGlobalKnowledge = false) {
    const trimmed = promptText.trim();
    if (trimmed === '') return;
    const state = get();
    const project = state.projects[state.activeProjectId];
    if (!project) return;
    const now = new Date().toISOString();

    const userMessage: ChatMessage = {
      id: `msg-${newId()}`,
      scopeType: 'nominal-data',
      scopeId: project.id,
      role: 'user',
      contentType: 'text',
      content: trimmed,
      createdAt: now,
    };
    const assistantMessage: ChatMessage = {
      id: `msg-${newId()}`,
      scopeType: 'nominal-data',
      scopeId: project.id,
      role: 'assistant',
      contentType: 'text',
      content: '',
      provenance: { model, createdAt: now, proposeMode, useGlobalKnowledge },
      createdAt: now,
    };

    const history = nominalDataChatHistory(state, project.id);
    const turns = buildTopicChatTurns(history, trimmed);

    set((s) => ({
      messages: { ...s.messages, [userMessage.id]: userMessage, [assistantMessage.id]: assistantMessage },
    }));

    void streamIntoNominalDataMessage(assistantMessage.id, model, turns, proposeMode, useGlobalKnowledge);
  },

  regenerateNominalDataChatMessage(assistantMessageId) {
    const state = get();
    const assistantMessage = state.messages[assistantMessageId];
    if (!assistantMessage || assistantMessage.role !== 'assistant' || assistantMessage.scopeType !== 'nominal-data') return;

    const fullHistory = nominalDataChatHistory(state, assistantMessage.scopeId);
    const index = fullHistory.findIndex((m) => m.id === assistantMessageId);
    if (index <= 0) return;
    const priorUser = fullHistory[index - 1];
    if (priorUser.role !== 'user' || typeof priorUser.content !== 'string') return;

    const turns = buildTopicChatTurns(fullHistory.slice(0, index - 1), priorUser.content);

    set((s) => ({
      messages: { ...s.messages, [assistantMessageId]: { ...assistantMessage, contentType: 'text', content: '' } },
    }));

    void streamIntoNominalDataMessage(
      assistantMessageId,
      modelFromProvenance(assistantMessage.provenance),
      turns,
      proposeModeFromProvenance(assistantMessage.provenance),
      globalKnowledgeFromProvenance(assistantMessage.provenance),
    );
  },

  applyDataProposal(messageId, proposalIndex) {
    const state = get();
    const message = state.messages[messageId];
    if (!message || message.contentType !== 'proposal') return;
    const content = message.content as ProposalMessageContent;
    const proposal = content.proposals[proposalIndex];
    if (!proposal || proposal.applied || proposal.rejected) return;

    const project = state.projects[state.activeProjectId];
    if (!project) return;
    // Matched against the exact key the model was given in its own context
    // (the live snapshot) — a proposal for a field that doesn't exist stays
    // un-appliable rather than silently inventing a new one.
    const definition = Object.values(state.fieldDefinitions).find((d) => d.key === proposal.key);
    if (!definition) return;

    const chain = {
      organizationId: project.organizationId,
      projectId: project.id,
      phaseId: project.activePhaseId,
      documentId: project.activeDocumentId,
    };
    const scopeId = scopeIdFor(chain, definition.scopeType);
    if (scopeId === undefined) return;

    get().setFieldValue(definition.id, { scopeType: definition.scopeType, scopeId }, { type: 'text', text: proposal.proposedValue });

    set((s) => {
      const msg = s.messages[messageId];
      if (!msg || msg.contentType !== 'proposal') return s;
      const c = msg.content as ProposalMessageContent;
      const proposals = c.proposals.map((p, i) => (i === proposalIndex ? { ...p, applied: true } : p));
      return { messages: { ...s.messages, [messageId]: { ...msg, content: { proposals } } } };
    });
  },

  rejectDataProposal(messageId, proposalIndex) {
    set((s) => {
      const msg = s.messages[messageId];
      if (!msg || msg.contentType !== 'proposal') return s;
      const c = msg.content as ProposalMessageContent;
      const proposals = c.proposals.map((p, i) => (i === proposalIndex ? { ...p, rejected: true } : p));
      return { messages: { ...s.messages, [messageId]: { ...msg, content: { proposals } } } };
    });
  },

  setDataProposalValue(messageId, proposalIndex, value) {
    set((s) => {
      const msg = s.messages[messageId];
      if (!msg || msg.contentType !== 'proposal') return s;
      const c = msg.content as ProposalMessageContent;
      const proposals = c.proposals.map((p, i) => (i === proposalIndex ? { ...p, proposedValue: value } : p));
      return { messages: { ...s.messages, [messageId]: { ...msg, content: { proposals } } } };
    });
  },

  /* ---------------- agent mode (§20) ---------------- */

  startAgentRun(input) {
    const project = get().projects[get().activeProjectId];
    const instruction = input.instruction.trim();
    if (!project || instruction === '' || input.documentIds.length === 0) return '';

    const run: AgentRun = {
      id: `agent-${newId()}`,
      projectId: project.id,
      instruction,
      targetScope: { kind: input.scope, documentIds: input.documentIds } satisfies AgentRunTargetScope,
      sourceIds: input.useGlobalKnowledge ? project.globalKnowledgeSourceIds : [],
      topicIds: input.topicIds,
      plan: null,
      proposedOperations: [],
      status: 'planning',
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ agentRuns: { ...s.agentRuns, [run.id]: run } }));
    void runAgentPlanStage(run.id, input.model);
    return run.id;
  },

  regenerateAgentPlan(runId, model) {
    set((s) => {
      const run = s.agentRuns[runId];
      if (!run) return s;
      return { agentRuns: { ...s.agentRuns, [runId]: { ...run, status: 'planning', plan: null, error: undefined } } };
    });
    void runAgentPlanStage(runId, model);
  },

  approveAgentPlan(runId, model) {
    set((s) => {
      const run = s.agentRuns[runId];
      if (!run || run.plan === null || run.plan === undefined) return s;
      return { agentRuns: { ...s.agentRuns, [runId]: { ...run, status: 'generating', error: undefined } } };
    });
    void runAgentOperationsStage(runId, model);
  },

  regenerateAgentOperations(runId, model) {
    set((s) => {
      const run = s.agentRuns[runId];
      if (!run) return s;
      return {
        agentRuns: {
          ...s.agentRuns,
          [runId]: { ...run, status: 'generating', proposedOperations: [], rejectedOperations: [], error: undefined },
        },
      };
    });
    void runAgentOperationsStage(runId, model);
  },

  cancelAgentRun(runId) {
    chatControllers.get(runId)?.abort();
    chatControllers.delete(runId);
    // Aborting the request alone would leave the run stuck showing
    // "planning"/"generating" forever, since the stage functions' AbortError
    // branch deliberately leaves state untouched (a superseding regenerate
    // shouldn't clobber a newer run's status). An explicit user Cancel needs
    // its own terminal state so the UI can offer retry/discard.
    set((s) => {
      const run = s.agentRuns[runId];
      if (!run || (run.status !== 'planning' && run.status !== 'generating')) return s;
      return { agentRuns: { ...s.agentRuns, [runId]: { ...run, status: 'error', error: 'Cancelled.' } } };
    });
  },

  discardAgentRun(runId) {
    set((s) => {
      const rest = { ...s.agentRuns };
      delete rest[runId];
      return { agentRuns: rest };
    });
  },

  applyAgentRun(runId) {
    const state = get();
    const run = state.agentRuns[runId];
    if (!run || run.status !== 'ready') return;
    const operations = run.proposedOperations as AgentOperation[];
    if (operations.length === 0) return;

    const project = state.projects[state.activeProjectId];
    if (!project) return;
    const chain = {
      organizationId: project.organizationId,
      projectId: project.id,
      phaseId: project.activePhaseId,
      documentId: project.activeDocumentId,
    };

    // Snapshotted before anything is mutated — §20 step 11 "support undo".
    // The pre-apply Records are never mutated in place elsewhere, only
    // replaced by `set`, so holding these references is a valid restore point.
    const undoSnapshot: AgentUndoSnapshot = { documents: state.documents, fieldValues: state.fieldValues };

    const byDocument = new Map<string, DocumentContentOp[]>();
    for (const op of operations) {
      if (!isDocumentContentOp(op)) continue;
      const list = byDocument.get(op.documentId) ?? [];
      list.push(op);
      byDocument.set(op.documentId, list);
    }
    if (byDocument.size > 0) {
      set((s) => {
        const documents = { ...s.documents };
        for (const [documentId, ops] of byDocument) {
          const doc = documents[documentId];
          if (!doc) continue;
          let content: unknown = doc.editorContent;
          for (const op of ops) content = applyOperationToDocumentContent(content, op);
          documents[documentId] = { ...doc, editorContent: content, updatedAt: new Date().toISOString() };
        }
        return { documents };
      });

      // The mounted TipTap instance for the active document captures its
      // content once at mount (`DocumentEditor`'s `useEditor` is keyed on
      // `doc.id`, not `doc.editorContent`) and never re-reads the store on an
      // external change — this is also why Topic Chat's insertions drive
      // `activeEditor` directly rather than writing `documents[id]` alone.
      // Writing the store above is still correct (it's what persists and
      // what a *closed* document's next open reads from) — but the live pane
      // needs an explicit resync if the run touched the document open right now.
      const after = get();
      const editor = after.activeEditor;
      const activeDocumentId = project.activeDocumentId;
      if (editor && !editor.isDestroyed && byDocument.has(activeDocumentId)) {
        editor.commands.setContent(editorContentOrEmpty(after.documents[activeDocumentId].editorContent), { emitUpdate: false });
      }
    }

    for (const op of operations) {
      if (op.op !== 'proposeDataUpdate') continue;
      // Matched against the exact key the model was given (the live Nominal
      // Data snapshot) — an unmatched key stays un-appliable, same rule as
      // Nominal Data Chat's applyDataProposal.
      const definition = Object.values(state.fieldDefinitions).find((d) => d.key === op.key);
      if (!definition) continue;
      const scopeId = scopeIdFor(chain, definition.scopeType);
      if (scopeId === undefined) continue;
      get().setFieldValue(definition.id, { scopeType: definition.scopeType, scopeId }, { type: 'text', text: op.proposedValue });
    }

    for (const op of operations) {
      if (op.op !== 'createTopic') continue;
      const topicId = get().addTopic(op.documentId, op.name);
      if (topicId && op.instructions) get().setTopicInstructions(topicId, op.instructions);
    }

    set((s) => {
      const current = s.agentRuns[runId];
      if (!current) return s;
      return { agentRuns: { ...s.agentRuns, [runId]: { ...current, status: 'applied', undoSnapshot, undone: false } } };
    });
  },

  undoAgentRun(runId) {
    const state = get();
    const run = state.agentRuns[runId];
    if (!run || run.status !== 'applied' || run.undone || !run.undoSnapshot) return;
    const snapshot = run.undoSnapshot as AgentUndoSnapshot;
    set(() => ({ documents: snapshot.documents, fieldValues: snapshot.fieldValues }));

    // Same resync the apply path needs (see applyAgentRun) — otherwise the
    // mounted editor keeps showing the applied content, and its own
    // debounced save would re-persist that stale content over the restore.
    const project = state.projects[state.activeProjectId];
    const editor = state.activeEditor;
    if (project && editor && !editor.isDestroyed) {
      editor.commands.setContent(editorContentOrEmpty(snapshot.documents[project.activeDocumentId]?.editorContent), { emitUpdate: false });
    }

    set((s) => {
      const current = s.agentRuns[runId];
      if (!current) return s;
      return { agentRuns: { ...s.agentRuns, [runId]: { ...current, undone: true } } };
    });
  },

  /* ---------------- rule chat (§14) ---------------- */

  sendRuleChatMessage(fieldId, promptText, model, useGlobalKnowledge = false) {
    const trimmed = promptText.trim();
    const state = get();
    if (trimmed === '' || !state.fieldDefinitions[fieldId]) return;

    const now = new Date().toISOString();
    const userMessage: ChatMessage = {
      id: `msg-${newId()}`,
      scopeType: 'rule',
      scopeId: fieldId,
      role: 'user',
      contentType: 'text',
      content: trimmed,
      createdAt: now,
    };
    const assistantMessage: ChatMessage = {
      id: `msg-${newId()}`,
      scopeType: 'rule',
      scopeId: fieldId,
      role: 'assistant',
      contentType: 'text',
      content: '',
      provenance: { model, createdAt: now, useGlobalKnowledge },
      createdAt: now,
    };
    const turns = buildTopicChatTurns(ruleChatHistory(state, fieldId), trimmed);

    set((s) => ({
      messages: { ...s.messages, [userMessage.id]: userMessage, [assistantMessage.id]: assistantMessage },
    }));
    void streamIntoRuleMessage(fieldId, assistantMessage.id, model, turns, useGlobalKnowledge);
  },

  regenerateRuleChatMessage(assistantMessageId) {
    const state = get();
    const assistantMessage = state.messages[assistantMessageId];
    if (!assistantMessage || assistantMessage.role !== 'assistant' || assistantMessage.scopeType !== 'rule') return;

    const fieldId = assistantMessage.scopeId;
    const fullHistory = ruleChatHistory(state, fieldId);
    const index = fullHistory.findIndex((m) => m.id === assistantMessageId);
    if (index <= 0) return;
    const priorUser = fullHistory[index - 1];
    if (priorUser.role !== 'user' || typeof priorUser.content !== 'string') return;

    const turns = buildTopicChatTurns(fullHistory.slice(0, index - 1), priorUser.content);
    set((s) => ({
      messages: { ...s.messages, [assistantMessageId]: { ...assistantMessage, contentType: 'text', content: '' } },
    }));
    void streamIntoRuleMessage(
      fieldId,
      assistantMessageId,
      modelFromProvenance(assistantMessage.provenance),
      turns,
      globalKnowledgeFromProvenance(assistantMessage.provenance),
    );
  },

  confirmRuleProposal(messageId) {
    const state = get();
    const message = state.messages[messageId];
    if (!message || message.contentType !== 'proposal' || message.scopeType !== 'rule') return;
    const content = message.content as RuleProposalMessageContent;
    if (content.confirmed || !content.testResult.ok) return;

    const fieldId = message.scopeId;
    if (!state.fieldDefinitions[fieldId]) return;

    const history = ruleChatHistory(state, fieldId);
    const index = history.findIndex((m) => m.id === messageId);
    const priorUser = index > 0 ? history[index - 1] : undefined;
    const sourceInstruction = priorUser && typeof priorUser.content === 'string' ? priorUser.content : '';
    const inputFieldIds = Object.values(state.fieldDefinitions)
      .filter((d) => content.usesFieldKeys.includes(d.key))
      .map((d) => d.id);

    const rule: Rule = {
      id: `rule-${newId()}`,
      fieldId,
      sourceInstruction,
      executableDefinition: { expression: content.expression, inputFieldIds } satisfies RuleExecutableDefinition,
      enabled: true,
      status: 'valid',
      lastResult: content.testResult.value,
    };

    set((s) => {
      const definition = s.fieldDefinitions[fieldId];
      if (!definition) return s;
      return {
        rules: { ...s.rules, [rule.id]: rule },
        fieldDefinitions: { ...s.fieldDefinitions, [fieldId]: { ...definition, ruleIds: [...definition.ruleIds, rule.id] } },
        messages: { ...s.messages, [messageId]: { ...message, content: { ...content, confirmed: true } } },
      };
    });
  },

  testRule(ruleId) {
    const state = get();
    const rule = state.rules[ruleId];
    if (!rule) return;
    const def = rule.executableDefinition as RuleExecutableDefinition;
    const { vars, funcs } = ruleVarsAndFuncs(ruleAvailableFields(state, rule.fieldId));
    const result = testRuleExpression(def.expression, vars, funcs);
    set((s) => ({
      rules: {
        ...s.rules,
        [ruleId]: result.ok
          ? { ...rule, status: 'valid', lastResult: result.value, error: undefined }
          : { ...rule, status: 'error', error: result.error },
      },
    }));
  },

  applyRuleValue(ruleId) {
    const state = get();
    const rule = state.rules[ruleId];
    if (!rule || !rule.enabled) return;
    const definition = state.fieldDefinitions[rule.fieldId];
    const project = state.projects[state.activeProjectId];
    if (!definition || !project) return;

    const def = rule.executableDefinition as RuleExecutableDefinition;
    const { vars, funcs } = ruleVarsAndFuncs(ruleAvailableFields(state, rule.fieldId));
    const result = testRuleExpression(def.expression, vars, funcs);
    if (!result.ok) {
      // Never a silent overwrite (§14) — a failing re-test only updates the
      // rule's own status, the field value is left exactly as it was.
      set((s) => ({ rules: { ...s.rules, [ruleId]: { ...rule, status: 'error', error: result.error } } }));
      return;
    }

    const chain = {
      organizationId: project.organizationId,
      projectId: project.id,
      phaseId: project.activePhaseId,
      documentId: project.activeDocumentId,
    };
    const scopeId = scopeIdFor(chain, definition.scopeType);
    if (scopeId === undefined) return;

    const now = new Date().toISOString();
    const value = ruleResultToFieldValue(definition.valueType, result.value);
    const source: ValueSource = { kind: 'computed', ruleId, formula: def.expression, inputFieldIds: def.inputFieldIds };
    const existing = findScopedValue(state.fieldValues, rule.fieldId, { scopeType: definition.scopeType, scopeId });
    const updated: ScopedFieldValue = existing
      ? { ...existing, value, status: 'needs_review', approval: { ...UNAPPROVED }, sourceHistory: [...existing.sourceHistory, source], updatedAt: now }
      : createComputedValue({ fieldId: rule.fieldId, scopeType: definition.scopeType, scopeId }, value, { ruleId, formula: def.expression, inputFieldIds: def.inputFieldIds }, now);

    set((s) => {
      const { values } = invalidateDependents({ ...s.fieldValues, [updated.id]: updated }, [rule.fieldId], now);
      return {
        fieldValues: values,
        rules: { ...s.rules, [ruleId]: { ...rule, status: 'valid', lastResult: result.value, error: undefined } },
      };
    });
  },

  toggleRuleEnabled(ruleId) {
    set((s) => {
      const rule = s.rules[ruleId];
      if (!rule) return s;
      return { rules: { ...s.rules, [ruleId]: { ...rule, enabled: !rule.enabled } } };
    });
  },

  deleteRule(ruleId) {
    set((s) => {
      const rule = s.rules[ruleId];
      if (!rule) return s;
      const rules = { ...s.rules };
      delete rules[ruleId];
      const definition = s.fieldDefinitions[rule.fieldId];
      const fieldDefinitions = definition
        ? { ...s.fieldDefinitions, [rule.fieldId]: { ...definition, ruleIds: definition.ruleIds.filter((id) => id !== ruleId) } }
        : s.fieldDefinitions;
      return { rules, fieldDefinitions };
    });
  },

  setRuleExpression(ruleId, expression) {
    const trimmed = expression.trim();
    if (trimmed === '') return;
    set((s) => {
      const rule = s.rules[ruleId];
      if (!rule) return s;
      const def = rule.executableDefinition as RuleExecutableDefinition;
      return {
        rules: {
          ...s.rules,
          [ruleId]: { ...rule, executableDefinition: { ...def, expression: trimmed } satisfies RuleExecutableDefinition, status: 'idle', error: undefined, lastResult: undefined },
        },
      };
    });
  },

  /* ---------------- save/load workflow (audit A1) ---------------- */

  buildActiveProjectWorkflow(name) {
    const state = get();
    const project = state.projects[state.activeProjectId];
    if (!project) return null;

    const phases = project.phaseIds
      .map((id) => state.phases[id])
      .filter((p): p is Phase => p !== undefined)
      .map((p) => ({ name: p.name, order: p.order, documentIds: p.documentIds }));
    const documentsById = Object.fromEntries(
      Object.values(state.documents).map((d) => [d.id, { id: d.id, name: d.name, order: d.order, settings: d.settings }]),
    );
    const fieldDefinitions = Object.values(state.fieldDefinitions);

    return buildWorkflowDefinition(name, phases, documentsById, fieldDefinitions, new Date().toISOString());
  },

  loadWorkflowIntoNewProject(definition) {
    const state = get();
    const organizationId = state.activeOrganizationId;
    const project = createProject(organizationId, definition.name);

    const phases: Phase[] = [];
    const documents: FlowDocument[] = [];
    definition.phases.forEach((wfPhase, phaseIndex) => {
      const phase = createPhase(project.id, wfPhase.name, phaseIndex);
      const phaseDocuments = wfPhase.documents.map((wfDoc, docIndex) => {
        const doc = createDocument(phase.id, wfDoc.name, docIndex);
        return { ...doc, settings: wfDoc.settings };
      });
      phase.documentIds = phaseDocuments.map((d) => d.id);
      phases.push(phase);
      documents.push(...phaseDocuments);
    });

    project.phaseIds = phases.map((p) => p.id);
    project.activePhaseId = phases[0]?.id ?? '';
    project.activeDocumentId = phases[0]?.documentIds[0] ?? '';

    set((s) => ({
      organizations: {
        ...s.organizations,
        [organizationId]: { ...s.organizations[organizationId], projectIds: [...s.organizations[organizationId].projectIds, project.id] },
      },
      projects: { ...s.projects, [project.id]: project },
      phases: { ...s.phases, ...Object.fromEntries(phases.map((p) => [p.id, p])) },
      documents: { ...s.documents, ...Object.fromEntries(documents.map((d) => [d.id, d])) },
      activeProjectId: project.id,
    }));

    // Field definitions are global (not per-project) — add any the workspace
    // doesn't already have, through the same action (and duplicate-key rule)
    // a user adding a field by hand would go through.
    for (const input of newFieldDefinitionsFrom(definition, Object.values(get().fieldDefinitions))) {
      get().addFieldDefinition(input);
    }

    return project.id;
  },

  /* ---------------- legacy ---------------- */

  acknowledgeLegacyArchive() {
    set((s) => (s.legacyArchive ? { legacyArchive: { ...s.legacyArchive, acknowledged: true } } : s));
  },

  replaceWorkspace(next) {
    set(next);
  },
}));

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

/**
 * Strip actions before writing — only the state shape is persisted.
 *
 * The pick is explicit rather than delegated to Zod: the entity schemas use
 * `z.looseObject` for forward-compatibility, which passes unknown keys straight
 * through, so parsing the store would carry every action function into the
 * "serialized" result. `JSON.stringify` happens to drop functions, but relying
 * on that would leave this function quietly not doing what its name promises.
 */
export function serializeWorkspace(store: WorkspaceStore): WorkspaceState {
  const picked: WorkspaceState = {
    schemaVersion: store.schemaVersion,
    organizations: store.organizations,
    activeOrganizationId: store.activeOrganizationId,
    projects: store.projects,
    phases: store.phases,
    documents: store.documents,
    fieldDefinitions: store.fieldDefinitions,
    fieldValues: store.fieldValues,
    individuals: store.individuals,
    plans: store.plans,
    assets: store.assets,
    localUser: store.localUser,
    rules: store.rules,
    topics: store.topics,
    messages: store.messages,
    knowledgeSources: store.knowledgeSources,
    agentRuns: store.agentRuns,
    activeProjectId: store.activeProjectId,
    activeRightTab: store.activeRightTab,
    activeTopicId: store.activeTopicId,
    legacyArchive: store.legacyArchive,
  };
  // Validate what we are about to persist; on failure keep the picked shape
  // rather than writing something the loader would then have to recover from.
  workspaceStateSchema.safeParse(picked);
  return picked;
}

let writeTimer: ReturnType<typeof setTimeout> | null = null;

/** Debounced localStorage persistence (spec §Task F.6: limit write frequency). */
export function startWorkspacePersistence(delayMs = 300): () => void {
  if (typeof window === 'undefined') return () => {};
  return useWorkspaceStore.subscribe((store) => {
    if (writeTimer !== null) clearTimeout(writeTimer);
    writeTimer = setTimeout(() => {
      try {
        window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(serializeWorkspace(store)));
      } catch {
        // Quota or serialization failure must not break the editing session.
      }
    }, delayMs);
  });
}

/* ------------------------------------------------------------------ */
/* Selectors                                                           */
/* ------------------------------------------------------------------ */

export function useActiveProject() {
  return useWorkspaceStore((s) => s.projects[s.activeProjectId]);
}

export function useActiveDocument(): FlowDocument | undefined {
  return useWorkspaceStore((s) => {
    const project = s.projects[s.activeProjectId];
    return project ? s.documents[project.activeDocumentId] : undefined;
  });
}
