import type { Node, XYPosition } from '@xyflow/react';
import type { TableValue, ValueType } from '../engine/types';

export type DataRow = { id: string; key: string; value: string };
export type DataNodeData = {
  /** Namespace label for `{{NAMESPACE:key}}`; aliases separated by `/`, `,` or `|`. */
  namespace: string;
  rows: DataRow[];
};

export type InputControl = 'text' | 'number' | 'slider';
export type InputNodeData = {
  varName: string;
  control: InputControl;
  textValue: string;
  numberValue: number;
  min: number;
  max: number;
  step: number;
};

export type FormulaNodeData = {
  varName: string;
  expression: string;
  /** Port ids, one per distinct incoming connection (see engine/ports.ts). */
  ports: string[];
};

export type DateNodeData = {
  varName: string;
  offset: number;
  unit: 'days' | 'months';
  format: string;
};

export type CombinerNodeData = {
  varName: string;
  separator: string;
  /** Edge ids of incoming connections, in stacking order. */
  order: string[];
  /** Port ids, one per distinct incoming connection (see engine/ports.ts). */
  ports: string[];
};

export type PageMargins = { top: number; right: number; bottom: number; left: number };

export type DocumentNodeData = {
  /** Display name — editable in the simplified canvas node. */
  name: string;
  /**
   * Rich HTML (bold/italic/underline/alignment/lists/page-break markers) as
   * well as plain text — `{{placeholders}}` resolve identically either way
   * since the resolver just regex-replaces tokens in the raw string.
   */
  template: string;
  /** Edge ids of incoming connections in merge-priority order (later overrides earlier). */
  order: string[];
  /** Port ids, one per distinct incoming connection (see engine/ports.ts). */
  ports: string[];
  /** Export filename pattern; may contain placeholders. */
  filename: string;
  orientation: 'portrait' | 'landscape';
  /** A4 page margins in mm, one per side. */
  margins: PageMargins;
  fontFamily: string;
  /** Body text size in pt. */
  fontSize: number;
  pageNumbering: boolean;
};

export type TemplateNodeData = {
  varName: string;
  template: string;
  /** Edge ids in merge-priority order. */
  order: string[];
  /** Port ids, one per distinct incoming connection (see engine/ports.ts). */
  ports: string[];
};

export type ImageEntry = {
  id: string;
  /** Identifier used by `{{image:name}}` placeholders. */
  name: string;
  /** Data URL; empty after .fluxdoc import (blobs stored by reference). */
  src: string;
  w: number;
  h: number;
};

/**
 * 'single' — edge-to-edge display of one image at its natural aspect ratio;
 * uploading/picking another image replaces it.
 * 'multi' — named collection (list UI), each feeding {{image:name}} by id.
 */
export type ImageLibraryMode = 'single' | 'multi';
export type ImageLibraryNodeData = { images: ImageEntry[]; mode: ImageLibraryMode };

export type TableNodeData = {
  /** Namespace label for `{{Табела:id}}` / `{{NS:key}}`; aliases via `/`, `,`, `|`. */
  namespace: string;
  table: TableValue;
};

export type ChartType = 'bar' | 'line' | 'pie' | 'area';
export type ChartNodeData = {
  chartType: ChartType;
  /** Column names; empty string = auto-pick. */
  xCol: string;
  yCol: string;
};

export type RunMode = 'auto' | 'manual';
export type ApiNodeData = {
  varName: string;
  /** May contain {{placeholders}} resolved from connected inputs. */
  url: string;
  /** Dot-path selector into the JSON response, e.g. `data.items[0].price`. */
  path: string;
  runMode: RunMode;
  /** Skip-if-cached: hash of the last successful request inputs. */
  lastHash: string;
  /** JSON-encoded last successful result (stale-while-revalidate). */
  cachedJson: string | null;
};

export type FileInterpretation = 'context' | 'table';
export type FileNodeData = {
  fileName: string;
  fileSize: number;
  /** Extracted text (CSV serialization for spreadsheets); null until upload. */
  text: string | null;
  /** Parsed grid for CSV/XLSX so the user can pick the `table` interpretation. */
  parsedTable: TableValue | null;
  pageCount: number | null;
  interpretation: FileInterpretation;
};

export type WeblinkNodeData = {
  url: string;
  runMode: RunMode;
  /** Skip-if-cached hash (the fetched URL). */
  lastHash: string;
  title: string;
  domain: string;
  /** Readability-extracted text; null until fetched (stale-while-revalidate). */
  cachedText: string | null;
};

export type ContextCombinerNodeData = {
  varName: string;
  /** Edge ids in corpus order. */
  order: string[];
  /** Port ids, one per distinct incoming connection (see engine/ports.ts). */
  ports: string[];
};

export type LlmModel = 'claude-sonnet-5' | 'claude-haiku-4-5' | 'claude-opus-4-8';

/** Shared config for all Claude-powered nodes (spec: common panel). */
export type LlmConfigData = {
  model: LlmModel;
  /** 0.0–1.0, step 0.1. Forwarded only to models that accept it. */
  temperature: number;
  maxTokens: number;
  runMode: RunMode;
  /** Skip-if-cached key of the last successful run. */
  lastHash: string;
  /** Last completed response (stale-while-revalidate). */
  cachedText: string | null;
};

export type InstructionNodeData = LlmConfigData & {
  varName: string;
  /** Custom prompt directive: summarize, rewrite, extract, draft… */
  prompt: string;
};

export type TranslatorNodeData = LlmConfigData & {
  varName: string;
  targetLang: string;
};

export type GroupNodeData = {
  label: string;
  /** Collapsed groups hide their member nodes. */
  collapsed: boolean;
  /**
   * Explicit membership (Batch E) — set on group creation, updated when a
   * node is dragged into/out of the group's bounds, and by "Remove from
   * group". Deliberately NOT re-derived from geometry on every render: that
   * would make "remove from group" immediately undo itself for a node still
   * sitting inside the frame (see engine/batch.ts nodesInGroup, still used
   * as the point-in-time detector at drag-end, not as a live source of truth).
   */
  memberIds: string[];
};

/** Free-floating sticky note — first-class node, feeds its text downstream as a string. */
export type NoteNodeData = { title: string; text: string };

export type FluxNode =
  | Node<DataNodeData, 'data'>
  | Node<InputNodeData, 'input'>
  | Node<FormulaNodeData, 'formula'>
  | Node<DateNodeData, 'date'>
  | Node<CombinerNodeData, 'combiner'>
  | Node<DocumentNodeData, 'document'>
  | Node<TemplateNodeData, 'template'>
  | Node<ImageLibraryNodeData, 'imageLibrary'>
  | Node<TableNodeData, 'table'>
  | Node<ChartNodeData, 'chart'>
  | Node<ApiNodeData, 'api'>
  | Node<FileNodeData, 'file'>
  | Node<WeblinkNodeData, 'weblink'>
  | Node<ContextCombinerNodeData, 'contextCombiner'>
  | Node<InstructionNodeData, 'instruction'>
  | Node<TranslatorNodeData, 'translator'>
  | Node<GroupNodeData, 'group'>
  | Node<NoteNodeData, 'note'>;

export type FluxNodeType = NonNullable<FluxNode['type']>;

/**
 * Flat patch type covering every node's data fields (field names are disjoint
 * across node types except `varName`, which is a string everywhere).
 */
export type FluxNodeDataPatch = Partial<
  DataNodeData &
    InputNodeData &
    FormulaNodeData &
    DateNodeData &
    CombinerNodeData &
    DocumentNodeData &
    TemplateNodeData &
    ImageLibraryNodeData &
    TableNodeData &
    ChartNodeData &
    ApiNodeData &
    FileNodeData &
    WeblinkNodeData &
    ContextCombinerNodeData &
    InstructionNodeData &
    TranslatorNodeData &
    GroupNodeData &
    NoteNodeData
>;

export const NODE_TITLES: Record<FluxNodeType, string> = {
  data: 'Data',
  input: 'Input',
  formula: 'Formula',
  date: 'Date',
  combiner: 'Combiner',
  document: 'Document',
  template: 'Template',
  imageLibrary: 'Images',
  table: 'Table',
  chart: 'Chart',
  api: 'API',
  file: 'File',
  weblink: 'Weblink',
  contextCombiner: 'Context',
  instruction: 'Instruction',
  translator: 'Translator',
  group: 'Group',
  note: 'Note',
};

/** Declared input handles per node type; connections are type-checked against `accepts`. */
export const INPUT_HANDLES: Record<FluxNodeType, { id: string; accepts: ValueType[] }[]> = {
  data: [],
  input: [],
  date: [],
  imageLibrary: [],
  table: [{ id: 'in', accepts: ['table'] }],
  file: [],
  weblink: [],
  note: [],
  chart: [{ id: 'in', accepts: ['table'] }],
  api: [{ id: 'in', accepts: ['string', 'number'] }],
  contextCombiner: [{ id: 'in', accepts: ['context', 'string'] }],
  group: [],
  instruction: [
    { id: 'in', accepts: ['string', 'number', 'html'] },
    { id: 'ctx', accepts: ['context'] },
  ],
  translator: [
    { id: 'in', accepts: ['string', 'number', 'html'] },
    { id: 'ctx', accepts: ['context'] },
  ],
  formula: [{ id: 'in', accepts: ['number', 'string'] }],
  combiner: [{ id: 'in', accepts: ['string', 'number'] }],
  template: [{ id: 'in', accepts: ['string', 'number', 'html', 'table'] }],
  document: [{ id: 'in', accepts: ['string', 'number', 'html', 'table', 'image'] }],
};

export const uid = (): string => Math.random().toString(36).slice(2, 9);

export function createNode(type: FluxNodeType, position: XYPosition): FluxNode {
  const id = `${type}-${uid()}`;
  switch (type) {
    case 'data':
      return {
        id,
        type,
        position,
        width: 244,
        height: 260,
        data: { namespace: 'DATA', rows: [{ id: uid(), key: 'key', value: '100' }] },
      };
    case 'input':
      return {
        id,
        type,
        position,
        width: 236,
        height: 210,
        data: { varName: 'value', control: 'slider', textValue: '', numberValue: 50, min: 0, max: 100, step: 1 },
      };
    case 'formula':
      return {
        id,
        type,
        position,
        width: 248,
        height: 270,
        data: { varName: 'result', expression: '', ports: [] },
      };
    case 'date':
      return {
        id,
        type,
        position,
        width: 224,
        height: 220,
        data: { varName: 'date', offset: 0, unit: 'days', format: 'YYYY-MM-DD' },
      };
    case 'combiner':
      return {
        id,
        type,
        position,
        width: 236,
        height: 280,
        data: { varName: 'combined', separator: '\n\n', order: [], ports: [] },
      };
    case 'document':
      return {
        id,
        type,
        position,
        width: 380,
        height: 560,
        data: {
          name: 'Document',
          template: 'Hello {{name}}',
          order: [],
          ports: [],
          filename: 'document - {{name}}',
          orientation: 'portrait',
          margins: { top: 20, right: 20, bottom: 20, left: 20 },
          fontFamily: 'Inter',
          fontSize: 11,
          pageNumbering: false,
        },
      };
    case 'template':
      return {
        id,
        type,
        position,
        width: 300,
        height: 320,
        data: { varName: 'block', template: '', order: [], ports: [] },
      };
    case 'imageLibrary':
      return { id, type, position, width: 260, height: 300, data: { images: [], mode: 'single' } };
    case 'table':
      return {
        id,
        type,
        position,
        width: 330,
        height: 320,
        data: {
          namespace: 'TABLE',
          table: {
            columns: [
              { name: 'Назив', type: 'string' },
              { name: 'Вредност', type: 'number' },
            ],
            rows: [
              ['Ставка 1', 100],
              ['Ставка 2', 250],
            ],
          },
        },
      };
    case 'chart':
      return {
        id,
        type,
        position,
        width: 300,
        height: 320,
        data: { chartType: 'bar', xCol: '', yCol: '' },
      };
    case 'api':
      return {
        id,
        type,
        position,
        width: 288,
        height: 280,
        data: { varName: 'api_value', url: '', path: '', runMode: 'auto', lastHash: '', cachedJson: null },
      };
    case 'file':
      return {
        id,
        type,
        position,
        width: 300,
        height: 300,
        data: {
          fileName: '',
          fileSize: 0,
          text: null,
          parsedTable: null,
          pageCount: null,
          interpretation: 'context',
        },
      };
    case 'weblink':
      return {
        id,
        type,
        position,
        width: 288,
        height: 300,
        data: { url: '', runMode: 'auto', lastHash: '', title: '', domain: '', cachedText: null },
      };
    case 'contextCombiner':
      return {
        id,
        type,
        position,
        width: 280,
        height: 260,
        data: { varName: 'context', order: [], ports: [] },
      };
    case 'instruction':
      return {
        id,
        type,
        position,
        width: 312,
        height: 400,
        data: {
          varName: 'result',
          prompt: '',
          model: 'claude-sonnet-5',
          temperature: 0.3,
          maxTokens: 1024,
          runMode: 'manual', // spec default for LLM nodes
          lastHash: '',
          cachedText: null,
        },
      };
    case 'translator':
      return {
        id,
        type,
        position,
        width: 312,
        height: 400,
        data: {
          varName: 'превод',
          targetLang: 'српски',
          model: 'claude-sonnet-5',
          temperature: 0.3,
          maxTokens: 1024,
          runMode: 'manual',
          lastHash: '',
          cachedText: null,
        },
      };
    case 'group':
      return {
        id,
        type,
        position,
        width: 460,
        height: 340,
        zIndex: -10,
        data: { label: 'Група', collapsed: false, memberIds: [] },
      };
    case 'note':
      // No explicit width/height: React Flow auto-measures the DOM (ResizeObserver),
      // so the node naturally grows/shrinks with the auto-sizing textarea's content.
      // A manual NodeResizer drag switches it to an explicit size, as expected.
      return {
        id,
        type,
        position,
        width: 220,
        data: { title: '', text: '' },
      };
  }
}
