import { z } from 'zod';
import { documentSettingsSchema } from '../schema';
import { fieldValueTypeSchema, scopeTypeSchema } from './types';
import type { DocumentSettings } from '../schema';
import type { FieldDefinition, FieldValueType, ScopeType } from './types';

/**
 * Save/load workflow (audit A1) — "the seed of the pack format… do not build
 * the marketplace." A workflow captures a project's *structure* — phase and
 * document names/order/settings, plus the current Nominal Data field
 * definitions (sections, keys, types) — never field values, Topics, rules,
 * or messages. Loading one creates a fresh project reproducing that
 * structure, the way a template/preset would.
 *
 * Field definitions are workspace-global (not per-project) in this schema,
 * so "this project's field definitions" is simply "the current field
 * definitions" — there is nothing narrower to scope to.
 */

export const WORKFLOW_FORMAT_VERSION = 1;

export const workflowFieldDefinitionSchema = z.object({
  key: z.string(),
  sectionKey: z.string(),
  valueType: fieldValueTypeSchema,
  namespace: z.string().optional(),
  required: z.boolean().optional(),
  order: z.number(),
  scopeType: scopeTypeSchema,
});
export type WorkflowFieldDefinition = z.infer<typeof workflowFieldDefinitionSchema>;

export const workflowDocumentSchema = z.object({
  name: z.string(),
  order: z.number(),
  settings: documentSettingsSchema,
});
export type WorkflowDocument = z.infer<typeof workflowDocumentSchema>;

export const workflowPhaseSchema = z.object({
  name: z.string(),
  order: z.number(),
  documents: z.array(workflowDocumentSchema),
});
export type WorkflowPhase = z.infer<typeof workflowPhaseSchema>;

export const workflowDefinitionSchema = z.object({
  formatVersion: z.literal(WORKFLOW_FORMAT_VERSION),
  name: z.string(),
  savedAt: z.string(),
  phases: z.array(workflowPhaseSchema),
  fieldDefinitions: z.array(workflowFieldDefinitionSchema),
});
export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;

export type WorkflowSourcePhase = { name: string; order: number; documentIds: string[] };
export type WorkflowSourceDocument = { id: string; name: string; order: number; settings: DocumentSettings };

/** Pure builder — no store/DOM access, so it's testable without a project in scope. */
export function buildWorkflowDefinition(
  name: string,
  phases: readonly WorkflowSourcePhase[],
  documentsById: Record<string, WorkflowSourceDocument>,
  fieldDefinitions: readonly FieldDefinition[],
  now: string,
): WorkflowDefinition {
  return {
    formatVersion: WORKFLOW_FORMAT_VERSION,
    name,
    savedAt: now,
    phases: [...phases]
      .sort((a, b) => a.order - b.order)
      .map((phase) => ({
        name: phase.name,
        order: phase.order,
        documents: phase.documentIds
          .map((id) => documentsById[id])
          .filter((d): d is WorkflowSourceDocument => d !== undefined)
          .sort((a, b) => a.order - b.order)
          .map((d) => ({ name: d.name, order: d.order, settings: d.settings })),
      })),
    fieldDefinitions: [...fieldDefinitions]
      .sort((a, b) => (a.sectionKey === b.sectionKey ? a.order - b.order : a.sectionKey.localeCompare(b.sectionKey)))
      .map((d) => ({
        key: d.key,
        sectionKey: d.sectionKey,
        valueType: d.valueType,
        namespace: d.namespace,
        required: d.required,
        order: d.order,
        scopeType: d.scopeType,
      })),
  };
}

/**
 * Zod-validates a raw import. Returns `null` (never throws) on anything that
 * doesn't parse or carries a format version this build doesn't understand —
 * same "never lose data to an exception, fail visibly instead" convention as
 * every other parser in this codebase.
 */
export function parseWorkflowDefinition(raw: unknown): WorkflowDefinition | null {
  const result = workflowDefinitionSchema.safeParse(raw);
  return result.success ? result.data : null;
}

export type WorkflowFieldDefinitionInput = {
  key: string;
  sectionKey: string;
  valueType: FieldValueType;
  namespace?: string;
  required?: boolean;
  scopeType: ScopeType;
};

/** Field definitions from the workflow that don't already exist (by key + scopeType) at the load target — mirrors addFieldDefinition's own duplicate rule. */
export function newFieldDefinitionsFrom(
  workflow: WorkflowDefinition,
  existing: readonly FieldDefinition[],
): WorkflowFieldDefinitionInput[] {
  const existingKeys = new Set(existing.map((d) => `${d.scopeType}:${d.key}`));
  return workflow.fieldDefinitions
    .filter((d) => !existingKeys.has(`${d.scopeType}:${d.key}`))
    .map((d) => ({
      key: d.key,
      sectionKey: d.sectionKey,
      valueType: d.valueType,
      namespace: d.namespace,
      required: d.required,
      scopeType: d.scopeType,
    }));
}
