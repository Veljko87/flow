import { z } from 'zod';
import type { JSONContent } from '@tiptap/core';

/**
 * Agent mode structured operations (brief §20): "Use Zod-validated structured
 * operations… Invalid operations must be rejected." The Agent never edits a
 * document by generating raw editor JSON — it emits one of these typed
 * operations, each Zod-validated before it is ever applied, so a malformed or
 * hallucinated operation is caught and shown to the user as rejected rather
 * than corrupting a document.
 */

const blockIndexTarget = z.number().int().min(-1);

export const insertBlockOpSchema = z.object({
  op: z.literal('insertBlock'),
  documentId: z.string().min(1),
  /** -1 means "at the very beginning of the document". */
  afterBlockIndex: blockIndexTarget,
  text: z.string().min(1),
});
export type InsertBlockOp = z.infer<typeof insertBlockOpSchema>;

export const replaceBlockOpSchema = z.object({
  op: z.literal('replaceBlock'),
  documentId: z.string().min(1),
  blockIndex: z.number().int().min(0),
  text: z.string().min(1),
});
export type ReplaceBlockOp = z.infer<typeof replaceBlockOpSchema>;

export const deleteBlockOpSchema = z.object({
  op: z.literal('deleteBlock'),
  documentId: z.string().min(1),
  blockIndex: z.number().int().min(0),
});
export type DeleteBlockOp = z.infer<typeof deleteBlockOpSchema>;

export const insertTableOpSchema = z.object({
  op: z.literal('insertTable'),
  documentId: z.string().min(1),
  afterBlockIndex: blockIndexTarget,
  rows: z.array(z.array(z.string())).min(1),
});
export type InsertTableOp = z.infer<typeof insertTableOpSchema>;

export const updateTokenOpSchema = z.object({
  op: z.literal('updateToken'),
  documentId: z.string().min(1),
  blockIndex: z.number().int().min(0),
  fieldKey: z.string().min(1),
  namespace: z.string().optional(),
});
export type UpdateTokenOp = z.infer<typeof updateTokenOpSchema>;

export const addSectionOpSchema = z.object({
  op: z.literal('addSection'),
  documentId: z.string().min(1),
  afterBlockIndex: blockIndexTarget,
  title: z.string().min(1),
});
export type AddSectionOp = z.infer<typeof addSectionOpSchema>;

export const addPageBreakOpSchema = z.object({
  op: z.literal('addPageBreak'),
  documentId: z.string().min(1),
  afterBlockIndex: blockIndexTarget,
});
export type AddPageBreakOp = z.infer<typeof addPageBreakOpSchema>;

export const proposeDataUpdateOpSchema = z.object({
  op: z.literal('proposeDataUpdate'),
  key: z.string().min(1),
  proposedValue: z.string().min(1),
  source: z.string().optional(),
  confidence: z.string().optional(),
});
export type ProposeDataUpdateOp = z.infer<typeof proposeDataUpdateOpSchema>;

export const createTopicOpSchema = z.object({
  op: z.literal('createTopic'),
  documentId: z.string().min(1),
  name: z.string().min(1),
  instructions: z.string().optional(),
});
export type CreateTopicOp = z.infer<typeof createTopicOpSchema>;

export const agentOperationSchema = z.discriminatedUnion('op', [
  insertBlockOpSchema,
  replaceBlockOpSchema,
  deleteBlockOpSchema,
  insertTableOpSchema,
  updateTokenOpSchema,
  addSectionOpSchema,
  addPageBreakOpSchema,
  proposeDataUpdateOpSchema,
  createTopicOpSchema,
]);
export type AgentOperation = z.infer<typeof agentOperationSchema>;

/** Operations that mutate a document's editor content, as opposed to Nominal Data or Topics. */
export type DocumentContentOp =
  | InsertBlockOp
  | ReplaceBlockOp
  | DeleteBlockOp
  | InsertTableOp
  | UpdateTokenOp
  | AddSectionOp
  | AddPageBreakOp;

export function isDocumentContentOp(op: AgentOperation): op is DocumentContentOp {
  return op.op !== 'proposeDataUpdate' && op.op !== 'createTopic';
}

/** The document an operation targets, or `undefined` for project-level operations. */
export function documentIdOf(op: AgentOperation): string | undefined {
  return isDocumentContentOp(op) ? op.documentId : undefined;
}

export type RejectedOperation = { raw: unknown; reason: string };
export type ParsedAgentOperations = { valid: AgentOperation[]; rejected: RejectedOperation[] };

/**
 * Parses a fenced/bare-fenced/raw JSON array of operations, Zod-validating
 * each entry independently — a malformed one is collected as `rejected` with
 * a human-readable reason (brief AC "Invalid Agent operation rejection")
 * rather than discarding the whole batch, since a single bad entry among ten
 * good ones is a very different situation from the whole response failing to
 * parse. `validDocumentIds` additionally rejects an otherwise well-shaped
 * operation that names a document outside the run's approved scope.
 *
 * Returns `null` only when nothing resembling an operations array parses at
 * all — the caller falls back to showing the raw text, same convention as
 * `parseTableResponse`/`parseProposalResponse`.
 */
export function parseAgentOperations(text: string, validDocumentIds: readonly string[]): ParsedAgentOperations | null {
  const fenced = /```json\s*([\s\S]*?)```/i.exec(text) ?? /```\s*([\s\S]*?)```/.exec(text);
  const candidate = (fenced ? fenced[1] : text).trim();
  if (candidate === '') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;

  const valid: AgentOperation[] = [];
  const rejected: RejectedOperation[] = [];
  const docIds = new Set(validDocumentIds);

  for (const item of parsed) {
    const result = agentOperationSchema.safeParse(item);
    if (!result.success) {
      rejected.push({ raw: item, reason: result.error.issues[0]?.message ?? 'Did not match any known operation shape.' });
      continue;
    }
    const targetDoc = documentIdOf(result.data);
    if (targetDoc !== undefined && !docIds.has(targetDoc)) {
      rejected.push({ raw: item, reason: `References document "${targetDoc}", which is outside this run's approved scope.` });
      continue;
    }
    valid.push(result.data);
  }
  return { valid, rejected };
}

function truncate(text: string, max = 60): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/** A one-line, human-readable description for the diff view — never repeats the document name, callers group by document. */
export function describeOperation(op: AgentOperation): string {
  switch (op.op) {
    case 'insertBlock':
      return `Insert new text ${op.afterBlockIndex < 0 ? 'at the beginning' : `after block ${op.afterBlockIndex + 1}`}: "${truncate(op.text)}"`;
    case 'replaceBlock':
      return `Replace block ${op.blockIndex + 1} with: "${truncate(op.text)}"`;
    case 'deleteBlock':
      return `Delete block ${op.blockIndex + 1}`;
    case 'insertTable':
      return `Insert a ${op.rows.length}×${op.rows[0]?.length ?? 0} table ${op.afterBlockIndex < 0 ? 'at the beginning' : `after block ${op.afterBlockIndex + 1}`}`;
    case 'updateToken':
      return `Insert a live reference to "${op.namespace ? `${op.namespace}:${op.fieldKey}` : op.fieldKey}" into block ${op.blockIndex + 1}`;
    case 'addSection':
      return `Add a new section "${op.title}" ${op.afterBlockIndex < 0 ? 'at the beginning' : `after block ${op.afterBlockIndex + 1}`}`;
    case 'addPageBreak':
      return `Insert a page break ${op.afterBlockIndex < 0 ? 'at the beginning' : `after block ${op.afterBlockIndex + 1}`}`;
    case 'proposeDataUpdate':
      return `Propose ${op.key} = "${truncate(op.proposedValue)}"`;
    case 'createTopic':
      return `Create a new Topic "${op.name}"`;
  }
}

/* ------------------------------------------------------------------ */
/* Document content — pure JSON transforms                             */
/* ------------------------------------------------------------------ */

type DocNode = { type: 'doc'; content: JSONContent[] };

function asDoc(content: unknown): DocNode {
  if (content && typeof content === 'object' && 'type' in content && (content as JSONContent).type === 'doc') {
    const existing = content as JSONContent;
    return { type: 'doc', content: Array.isArray(existing.content) ? existing.content : [] };
  }
  return { type: 'doc', content: [] };
}

/** One paragraph per blank-line-separated block — mirrors the store's own text→editor conversion (Task D). */
function textToParagraphs(text: string): JSONContent[] {
  return text.split(/\n{2,}/).map((block) => ({
    type: 'paragraph',
    content: block.trim() === '' ? [] : [{ type: 'text', text: block.replace(/\s+/g, ' ').trim() }],
  }));
}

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

/** Clamps an `afterBlockIndex` (`-1` = start) to a valid splice position within `length`. */
function insertionIndex(afterBlockIndex: number, length: number): number {
  if (afterBlockIndex < 0) return 0;
  return Math.min(afterBlockIndex + 1, length);
}

/**
 * Applies one document-content operation to a document's TipTap JSON,
 * returning a new doc (never mutates the input). Out-of-range block indices
 * clamp rather than throw — the Agent's plan/operations stages are separate
 * Claude calls, and a document can only have shifted by insertions the model
 * already knows about, but clamping keeps `apply` a total function regardless.
 */
export function applyOperationToDocumentContent(content: unknown, op: DocumentContentOp): DocNode {
  const doc = asDoc(content);
  const blocks = doc.content;

  switch (op.op) {
    case 'insertBlock': {
      const at = insertionIndex(op.afterBlockIndex, blocks.length);
      return { type: 'doc', content: [...blocks.slice(0, at), ...textToParagraphs(op.text), ...blocks.slice(at)] };
    }
    case 'replaceBlock': {
      if (op.blockIndex >= blocks.length) return doc;
      return {
        type: 'doc',
        content: [...blocks.slice(0, op.blockIndex), ...textToParagraphs(op.text), ...blocks.slice(op.blockIndex + 1)],
      };
    }
    case 'deleteBlock': {
      if (op.blockIndex >= blocks.length) return doc;
      return { type: 'doc', content: [...blocks.slice(0, op.blockIndex), ...blocks.slice(op.blockIndex + 1)] };
    }
    case 'insertTable': {
      const at = insertionIndex(op.afterBlockIndex, blocks.length);
      return { type: 'doc', content: [...blocks.slice(0, at), ...tableRowsToTableNode(op.rows), ...blocks.slice(at)] };
    }
    case 'addSection': {
      const at = insertionIndex(op.afterBlockIndex, blocks.length);
      const section: JSONContent[] = [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: op.title }] },
        { type: 'paragraph', content: [] },
      ];
      return { type: 'doc', content: [...blocks.slice(0, at), ...section, ...blocks.slice(at)] };
    }
    case 'addPageBreak': {
      const at = insertionIndex(op.afterBlockIndex, blocks.length);
      return { type: 'doc', content: [...blocks.slice(0, at), { type: 'pageBreak' }, ...blocks.slice(at)] };
    }
    case 'updateToken': {
      if (op.blockIndex >= blocks.length) return doc;
      const target = blocks[op.blockIndex];
      const targetContent = Array.isArray(target.content) ? target.content : [];
      const token: JSONContent = {
        type: 'nominalDataToken',
        attrs: { fieldId: '', namespace: op.namespace ?? '', key: op.fieldKey, mode: 'detached' },
      };
      const updated: JSONContent = { ...target, content: [...targetContent, token] };
      return { type: 'doc', content: [...blocks.slice(0, op.blockIndex), updated, ...blocks.slice(op.blockIndex + 1)] };
    }
  }
}

/** A short plain-text label for one top-level block — used to number blocks for the Agent's context and for diff "before" previews. */
export function describeBlock(block: JSONContent): string {
  const flattenText = (node: JSONContent): string => {
    if (typeof node.text === 'string') return node.text;
    if (!Array.isArray(node.content)) return '';
    return node.content.map(flattenText).join(' ');
  };
  switch (block.type) {
    case 'heading':
      return `Heading: ${truncate(flattenText(block))}`;
    case 'table':
      return `Table (${Array.isArray(block.content) ? block.content.length : 0} rows)`;
    case 'pageBreak':
      return 'Page break';
    default:
      return `Paragraph: ${truncate(flattenText(block)) || '(empty)'}`;
  }
}

/** Numbered block listing for the Agent's prompt context — indices match `blockIndex`/`afterBlockIndex` exactly. */
export function describeDocumentBlocks(content: unknown): string {
  const blocks = asDoc(content).content;
  if (blocks.length === 0) return '(empty document)';
  return blocks.map((block, i) => `[${i}] ${describeBlock(block)}`).join('\n');
}
