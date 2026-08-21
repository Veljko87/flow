import { mergeAttributes, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Color, FontFamily, FontSize, LineHeight, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import TextAlign from '@tiptap/extension-text-align';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { ReactNodeViewRenderer } from '@tiptap/react';
import type { Extensions, JSONContent } from '@tiptap/core';
import { NominalDataTokenView } from './NominalDataTokenView';

/**
 * Flow Docs document schema (spec §8).
 *
 * Content is persisted as structured TipTap/ProseMirror JSON — never as
 * uncontrolled HTML — so tables stay real tables, tokens stay addressable, and
 * the Agent's structured operations in Task E have something to target.
 */

/* ------------------------------------------------------------------ */
/* Page break                                                          */
/* ------------------------------------------------------------------ */

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pageBreak: {
      /** Insert an explicit page break at the cursor. */
      setPageBreak: () => ReturnType;
    };
    flowHorizontalRule: {
      setHorizontalRule: () => ReturnType;
      /** Update the attributes of the currently selected rule. */
      updateHorizontalRule: (attrs: Partial<HorizontalRuleAttrs>) => ReturnType;
    };
    nominalDataToken: {
      /** Insert a live/detached Nominal Data reference (wired up in Task C). */
      insertNominalDataToken: (attrs: NominalDataTokenNodeAttrs) => ReturnType;
    };
    responseBlock: {
      /** "Insert as linked content" (§16) — wraps generated content with its provenance. */
      insertResponseBlock: (attrs: ResponseBlockAttrs, content: JSONContent[]) => ReturnType;
    };
  }
}

/**
 * An explicit page break. Perfect automatic reflow across pages is deferred
 * (§8 permits this), but a deliberate break must be real: it is a node in the
 * document, it survives persistence, and it maps to a CSS page break on print.
 */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-page-break]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-page-break': '', class: 'page-break' }),
    ];
  },

  addCommands() {
    return {
      setPageBreak:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    };
  },

  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => this.editor.commands.setPageBreak() };
  },
});

/* ------------------------------------------------------------------ */
/* Horizontal rule                                                     */
/* ------------------------------------------------------------------ */

export type HorizontalRuleAttrs = {
  /** Percentage of the content width. */
  width: number;
  /** Line thickness in px. */
  thickness: number;
  alignment: 'left' | 'center' | 'right';
  /** Vertical spacing above/below in px. */
  spacing: number;
};

export const HORIZONTAL_RULE_DEFAULTS: HorizontalRuleAttrs = {
  width: 100,
  thickness: 1,
  alignment: 'center',
  spacing: 12,
};

/**
 * Replaces StarterKit's plain `<hr>` with a configurable rule (§9): width,
 * thickness, alignment and spacing are real, persisted attributes and are
 * carried into print. Distinct from non-printing guides, which are decorations
 * and never part of the document.
 */
export const FlowHorizontalRule = Node.create({
  name: 'horizontalRule',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      width: {
        default: HORIZONTAL_RULE_DEFAULTS.width,
        parseHTML: (el) => Number(el.getAttribute('data-width') ?? HORIZONTAL_RULE_DEFAULTS.width),
        renderHTML: (attrs) => ({ 'data-width': String(attrs.width) }),
      },
      thickness: {
        default: HORIZONTAL_RULE_DEFAULTS.thickness,
        parseHTML: (el) =>
          Number(el.getAttribute('data-thickness') ?? HORIZONTAL_RULE_DEFAULTS.thickness),
        renderHTML: (attrs) => ({ 'data-thickness': String(attrs.thickness) }),
      },
      alignment: {
        default: HORIZONTAL_RULE_DEFAULTS.alignment,
        parseHTML: (el) => el.getAttribute('data-alignment') ?? HORIZONTAL_RULE_DEFAULTS.alignment,
        renderHTML: (attrs) => ({ 'data-alignment': String(attrs.alignment) }),
      },
      spacing: {
        default: HORIZONTAL_RULE_DEFAULTS.spacing,
        parseHTML: (el) => Number(el.getAttribute('data-spacing') ?? HORIZONTAL_RULE_DEFAULTS.spacing),
        renderHTML: (attrs) => ({ 'data-spacing': String(attrs.spacing) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-horizontal-rule]' }, { tag: 'hr' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const width = Number(node.attrs.width) || HORIZONTAL_RULE_DEFAULTS.width;
    const thickness = Number(node.attrs.thickness) || HORIZONTAL_RULE_DEFAULTS.thickness;
    const spacing = Number(node.attrs.spacing) || 0;
    const alignment = String(node.attrs.alignment);
    const margin =
      alignment === 'left' ? '0 auto 0 0' : alignment === 'right' ? '0 0 0 auto' : '0 auto';

    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-horizontal-rule': '',
        class: 'flow-hr',
        style: `padding:${spacing}px 0;`,
      }),
      [
        'div',
        {
          style: `width:${width}%;border-top:${thickness}px solid currentColor;margin:${margin};`,
        },
      ],
    ];
  },

  addCommands() {
    return {
      setHorizontalRule:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { ...HORIZONTAL_RULE_DEFAULTS } }),
      updateHorizontalRule:
        (attrs) =>
        ({ commands }) =>
          commands.updateAttributes(this.name, attrs),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Nominal Data token (extension point for Task C)                     */
/* ------------------------------------------------------------------ */

export type NominalDataTokenNodeAttrs = {
  fieldId: string;
  namespace: string;
  key: string;
  mode: 'live' | 'detached';
};

/**
 * Inline reference to a Nominal Data field.
 *
 * Task B only establishes the node so tokens round-trip through persistence
 * and export; Task C adds insertion, drag-and-drop, live resolution, and the
 * unresolved state. Binding is by stable `fieldId` (§13) so renaming a key
 * never orphans a token.
 */
export const NominalDataToken = Node.create({
  name: 'nominalDataToken',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      fieldId: { default: '' },
      namespace: { default: '' },
      key: { default: '' },
      mode: { default: 'live' },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-nominal-token]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const ns = String(node.attrs.namespace ?? '');
    const key = String(node.attrs.key ?? '');
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-nominal-token': '', class: 'flow-token' }),
      ns ? `${ns}:${key}` : key,
    ];
  },

  addCommands() {
    return {
      insertNominalDataToken:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs }),
    };
  },

  // On-screen live resolution (audit B4) — `renderHTML` above stays the
  // static ns:key label used for HTML serialization (print/export); this
  // NodeView is what the editor itself actually displays while authoring.
  addNodeView() {
    return ReactNodeViewRenderer(NominalDataTokenView);
  },
});

/* ------------------------------------------------------------------ */
/* Linked chat response (Task D §16)                                   */
/* ------------------------------------------------------------------ */

export type ResponseBlockAttrs = {
  topicId: string;
  responseId: string;
  /** The user prompt that produced this response — carried for "inspect provenance". */
  prompt: string;
  createdAt: string;
  model: string;
};

function formatResponseCaption(attrs: ResponseBlockAttrs): string {
  const date = new Date(attrs.createdAt);
  const dateLabel = Number.isNaN(date.getTime()) ? attrs.createdAt : date.toLocaleDateString();
  return `Linked · ${attrs.model || 'assistant'} · ${dateLabel}`;
}

/**
 * "Insert as linked content" (§16), the alternative to a plain editable
 * copy: the block holds real, still-editable paragraph content but carries
 * its `ResponseProvenance` (topic, prompt, model, timestamp) as node
 * attributes, and shows a small caption while authoring so the source is
 * always inspectable at a glance rather than hidden behind a click.
 *
 * The caption is CSS `::before` content in the editor stylesheet only — the
 * print pipeline (`printDocument.ts`) builds its own stylesheet from scratch
 * and never loads this one, so the caption is structurally absent from
 * paper without any extra suppression logic.
 */
export const ResponseBlock = Node.create({
  name: 'responseBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      topicId: { default: '' },
      responseId: { default: '' },
      prompt: { default: '' },
      createdAt: { default: '' },
      model: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-response-block]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const attrs = node.attrs as ResponseBlockAttrs;
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-response-block': '',
        class: 'flow-response-block',
        'data-caption': formatResponseCaption(attrs),
        ...(attrs.prompt.trim() !== '' ? { title: `Prompt: ${attrs.prompt}` } : {}),
      }),
      0,
    ];
  },

  addCommands() {
    return {
      insertResponseBlock:
        (attrs, content) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs, content }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Extension set                                                       */
/* ------------------------------------------------------------------ */

export function buildExtensions(): Extensions {
  return [
    StarterKit.configure({
      // Replaced by the configurable Flow Docs rule below.
      horizontalRule: false,
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: false, autolink: true },
    }),

    // Marks and styling
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    LineHeight,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),

    // Blocks
    Image.configure({ inline: false, allowBase64: true }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,

    // Flow Docs custom nodes
    FlowHorizontalRule,
    PageBreak,
    NominalDataToken,
    ResponseBlock,

    Placeholder.configure({ placeholder: 'Start writing…' }),
  ];
}

/** Empty structured document — used for brand-new documents. */
export const EMPTY_DOC = { type: 'doc', content: [{ type: 'paragraph' }] } as const;
