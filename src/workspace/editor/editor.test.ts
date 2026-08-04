// @vitest-environment jsdom
/**
 * Task B — document editor.
 *
 * Exercises the real TipTap schema headlessly rather than mocking it, so these
 * tests fail if an extension is misconfigured or a custom node stops
 * round-tripping.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions, EMPTY_DOC, HORIZONTAL_RULE_DEFAULTS } from './extensions';
import { NonPrintingChars } from './nonPrintingChars';
import { pageDimensions, mmToPx } from './DocumentEditor';
import { buildPrintHtml } from './printDocument';
import { createEmptyWorkspace, DEFAULT_DOCUMENT_SETTINGS } from '../schema';
import { useWorkspaceStore } from '../useWorkspaceStore';
import type { JSONContent } from '@tiptap/core';
import type { DocumentSettings } from '../schema';

/**
 * `JSONContent.content` is a loose union in TipTap's types; narrow it once here
 * so the table assertions stay readable.
 */
function findTable(editor: Editor): JSONContent | undefined {
  const content = editor.getJSON().content as JSONContent[] | undefined;
  return content?.find((n) => n.type === 'table');
}

function makeEditor(content: unknown = EMPTY_DOC, nonPrinting = false): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: [...buildExtensions(), NonPrintingChars.configure({ visible: nonPrinting })],
    content: content as never,
  });
}

/* ------------------------------------------------------------------ */
/* Schema                                                              */
/* ------------------------------------------------------------------ */

describe('editor schema', () => {
  it('stores content as structured JSON, not an HTML string', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>Технички опис</p>');
    const json = editor.getJSON();
    expect(typeof json).toBe('object');
    expect(json.type).toBe('doc');
    expect(JSON.stringify(json)).toContain('Технички опис');
    editor.destroy();
  });

  it('supports every mark and block the spec requires', () => {
    const editor = makeEditor();
    const names = new Set(Object.keys(editor.schema.nodes).concat(Object.keys(editor.schema.marks)));
    for (const required of [
      'paragraph', 'heading', 'bold', 'italic', 'underline', 'textStyle', 'highlight',
      'link', 'image', 'bulletList', 'orderedList', 'taskList', 'taskItem',
      'table', 'tableRow', 'tableHeader', 'tableCell',
      'horizontalRule', 'pageBreak', 'nominalDataToken', 'responseBlock', 'hardBreak',
    ]) {
      expect(names.has(required), `missing schema entry: ${required}`).toBe(true);
    }
    editor.destroy();
  });

  it('round-trips Cyrillic content through JSON', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>Инвеститор: „Градитељ“ д.о.о. Београд</p>');
    const json = editor.getJSON();
    const restored = makeEditor(json);
    expect(restored.getText()).toContain('Градитељ');
    editor.destroy();
    restored.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Formatting commands                                                 */
/* ------------------------------------------------------------------ */

describe('toolbar formatting commands', () => {
  it('applies bold to a selection', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>hello</p>');
    editor.commands.selectAll();
    editor.commands.toggleBold();
    expect(editor.isActive('bold')).toBe(true);
    expect(editor.getHTML()).toContain('<strong>');
    editor.destroy();
  });

  it('applies a heading and returns to normal text', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>Title</p>');
    // Block transforms act on the block containing the caret.
    editor.commands.setTextSelection(2);
    editor.commands.setHeading({ level: 2 });
    expect(editor.isActive('heading', { level: 2 })).toBe(true);
    editor.commands.setParagraph();
    expect(editor.isActive('paragraph')).toBe(true);
    editor.destroy();
  });

  it('applies alignment, colour, font family and line height', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>styled</p>');
    editor.commands.selectAll();
    editor.commands.setTextAlign('center');
    editor.commands.setColor('#c83b3b');
    editor.commands.setFontFamily('Georgia');
    editor.commands.setLineHeight('2');
    expect(editor.isActive({ textAlign: 'center' })).toBe(true);
    expect(editor.getAttributes('textStyle').color).toBe('#c83b3b');
    expect(editor.getAttributes('textStyle').fontFamily).toBe('Georgia');
    editor.destroy();
  });

  it('toggles the three list types', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>item</p>');
    // A caret inside the paragraph, not an AllSelection: list wrapping acts on
    // the block containing the cursor.
    editor.commands.setTextSelection(2);

    editor.commands.toggleBulletList();
    expect(editor.isActive('bulletList')).toBe(true);
    editor.commands.toggleBulletList();

    editor.commands.toggleOrderedList();
    expect(editor.isActive('orderedList')).toBe(true);
    editor.commands.toggleOrderedList();

    editor.commands.toggleTaskList();
    expect(editor.isActive('taskList')).toBe(true);
    editor.destroy();
  });

  it('clears formatting', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p><strong><em>messy</em></strong></p>');
    editor.commands.selectAll();
    expect(editor.isActive('bold')).toBe(true);
    editor.commands.unsetAllMarks();
    expect(editor.isActive('bold')).toBe(false);
    editor.destroy();
  });

  it('supports undo and redo', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>one</p>');
    editor.commands.insertContent(' two');
    const withTwo = editor.getText();
    editor.commands.undo();
    expect(editor.getText()).not.toBe(withTwo);
    editor.commands.redo();
    expect(editor.getText()).toBe(withTwo);
    editor.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Horizontal rules                                                    */
/* ------------------------------------------------------------------ */

describe('horizontal rules', () => {
  it('inserts with the documented default attributes', () => {
    const editor = makeEditor();
    editor.commands.setHorizontalRule();
    const hr = editor.getJSON().content?.find((n) => n.type === 'horizontalRule');
    expect(hr).toBeDefined();
    expect(hr?.attrs).toMatchObject(HORIZONTAL_RULE_DEFAULTS);
    editor.destroy();
  });

  it('updates width, thickness, alignment and spacing, and persists them', () => {
    const editor = makeEditor();
    editor.commands.setHorizontalRule();
    // Select the rule so updateAttributes targets it.
    editor.commands.selectAll();
    editor.commands.updateHorizontalRule({ width: 60, thickness: 3, alignment: 'left', spacing: 24 });

    const hr = editor.getJSON().content?.find((n) => n.type === 'horizontalRule');
    expect(hr?.attrs).toMatchObject({ width: 60, thickness: 3, alignment: 'left', spacing: 24 });

    // And they survive a JSON round-trip.
    const restored = makeEditor(editor.getJSON());
    const restoredHr = restored.getJSON().content?.find((n) => n.type === 'horizontalRule');
    expect(restoredHr?.attrs).toMatchObject({ width: 60, thickness: 3 });
    editor.destroy();
    restored.destroy();
  });

  it('renders width and thickness into HTML for print', () => {
    const editor = makeEditor();
    editor.commands.setHorizontalRule();
    editor.commands.selectAll();
    editor.commands.updateHorizontalRule({ width: 45, thickness: 4 });
    // Compare with whitespace stripped — the DOM normalises inline styles to
    // `width: 45%;` when serialising, which is not worth asserting literally.
    const html = editor.getHTML().replace(/\s+/g, '');
    expect(html).toContain('width:45%');
    expect(html).toContain('border-top:4pxsolid');
    editor.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

describe('document tables', () => {
  it('inserts a real structured table with a header row — never an image', () => {
    const editor = makeEditor();
    editor.commands.insertTable({ rows: 4, cols: 3, withHeaderRow: true });

    const table = findTable(editor);
    expect(table).toBeDefined();
    expect(table?.content).toHaveLength(4);
    expect(table?.content?.[0]?.content?.every((c) => c.type === 'tableHeader')).toBe(true);

    const html = editor.getHTML();
    expect(html).toContain('<table');
    expect(html).not.toContain('<img');
    editor.destroy();
  });

  it('adds and removes rows and columns', () => {
    const editor = makeEditor();
    editor.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true });
    const rows = () => findTable(editor)?.content?.length ?? 0;
    const cols = () => findTable(editor)?.content?.[0]?.content?.length ?? 0;

    expect(rows()).toBe(3);
    editor.commands.addRowAfter();
    expect(rows()).toBe(4);
    editor.commands.deleteRow();
    expect(rows()).toBe(3);

    expect(cols()).toBe(3);
    editor.commands.addColumnAfter();
    expect(cols()).toBe(4);
    editor.commands.deleteColumn();
    expect(cols()).toBe(3);
    editor.destroy();
  });

  it('deletes the whole table', () => {
    const editor = makeEditor();
    editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
    expect(editor.getJSON().content?.some((n) => n.type === 'table')).toBe(true);
    editor.commands.deleteTable();
    expect(editor.getJSON().content?.some((n) => n.type === 'table')).toBe(false);
    editor.destroy();
  });

  it('preserves cell content across a JSON round-trip', () => {
    const editor = makeEditor();
    editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
    editor.commands.insertContent('Површина');
    const restored = makeEditor(editor.getJSON());
    expect(restored.getText()).toContain('Површина');
    editor.destroy();
    restored.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Page breaks                                                         */
/* ------------------------------------------------------------------ */

describe('page breaks', () => {
  it('inserts a real page-break node that survives persistence', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>before</p>');
    editor.commands.setPageBreak();
    expect(editor.getJSON().content?.some((n) => n.type === 'pageBreak')).toBe(true);

    const restored = makeEditor(editor.getJSON());
    expect(restored.getJSON().content?.some((n) => n.type === 'pageBreak')).toBe(true);
    editor.destroy();
    restored.destroy();
  });

  it('renders a break marker into HTML that print CSS can act on', () => {
    const editor = makeEditor();
    editor.commands.setPageBreak();
    expect(editor.getHTML()).toContain('data-page-break');
    editor.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Non-printing characters — the load-bearing constraint               */
/* ------------------------------------------------------------------ */

describe('non-printing characters', () => {
  const sample = '<p>one two</p><p>three</p>';

  it('does not alter the stored document when toggled on', () => {
    const editor = makeEditor();
    editor.commands.setContent(sample);
    const before = JSON.stringify(editor.getJSON());

    editor.commands.setNonPrintingChars(true);
    const after = JSON.stringify(editor.getJSON());

    expect(after).toBe(before);
    editor.destroy();
  });

  it('does not alter the document when toggled off again', () => {
    const editor = makeEditor(EMPTY_DOC, true);
    editor.commands.setContent(sample);
    const before = JSON.stringify(editor.getJSON());
    editor.commands.setNonPrintingChars(false);
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    editor.destroy();
  });

  it('never leaks marker glyphs into the document text', () => {
    const editor = makeEditor(EMPTY_DOC, true);
    editor.commands.setContent(sample);
    editor.commands.setNonPrintingChars(true);
    const text = editor.getText();
    for (const glyph of ['¶', '·', '→', '↵']) {
      expect(text).not.toContain(glyph);
    }
    editor.destroy();
  });

  it('never leaks markers into exported HTML, so they cannot print', () => {
    const editor = makeEditor(EMPTY_DOC, true);
    editor.commands.setContent(sample);
    editor.commands.setNonPrintingChars(true);
    const html = editor.getHTML();
    expect(html).not.toContain('npc');
    expect(html).not.toContain('¶');
    editor.destroy();
  });

  it('leaves undo history untouched — the toggle is not an edit', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>content</p>');
    editor.commands.insertContent(' more');
    const expected = editor.getText();

    editor.commands.setNonPrintingChars(true);
    editor.commands.setNonPrintingChars(false);

    // A single undo must still reverse the last real edit, not a toggle.
    editor.commands.undo();
    expect(editor.getText()).not.toBe(expected);
    editor.commands.redo();
    expect(editor.getText()).toBe(expected);
    editor.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Nominal Data token (Task C extension point)                         */
/* ------------------------------------------------------------------ */

describe('nominal data token', () => {
  it('round-trips its stable fieldId binding', () => {
    const editor = makeEditor();
    editor.commands.insertNominalDataToken({
      fieldId: 'field-abc',
      namespace: 'МЕТА',
      key: 'Инвеститор',
      mode: 'live',
    });
    const restored = makeEditor(editor.getJSON());
    const json = JSON.stringify(restored.getJSON());
    expect(json).toContain('field-abc');
    expect(json).toContain('Инвеститор');
    editor.destroy();
    restored.destroy();
  });
});

describe('linked response block (Task D §16)', () => {
  it('round-trips its provenance attributes and inner content', () => {
    const editor = makeEditor();
    editor.commands.insertResponseBlock(
      { topicId: 'topic-1', responseId: 'msg-1', prompt: 'напиши опис', createdAt: '2026-01-01T00:00:00Z', model: 'claude-sonnet-5' },
      [{ type: 'paragraph', content: [{ type: 'text', text: 'Генерисани текст' }] }],
    );
    const restored = makeEditor(editor.getJSON());
    const json = JSON.stringify(restored.getJSON());
    expect(json).toContain('topic-1');
    expect(json).toContain('msg-1');
    expect(json).toContain('напиши опис');
    expect(json).toContain('claude-sonnet-5');
    expect(restored.getText()).toContain('Генерисани текст');
    editor.destroy();
    restored.destroy();
  });

  it('renders a caption via a data attribute, not literal text in the model', () => {
    const editor = makeEditor();
    editor.commands.insertResponseBlock(
      { topicId: 't', responseId: 'm', prompt: '', createdAt: '2026-01-01T00:00:00Z', model: 'claude-haiku-4-5' },
      [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
    );
    const html = editor.getHTML();
    expect(html).toContain('data-caption="Linked · claude-haiku-4-5');
    // The caption is CSS ::before content — it must never be real text content.
    expect(editor.getText()).not.toContain('Linked ·');
    editor.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Print                                                               */
/* ------------------------------------------------------------------ */

describe('print output', () => {
  const settings = DEFAULT_DOCUMENT_SETTINGS;

  it('prints a linked response block\'s content, and neutralizes its border/spacing for paper', () => {
    const editor = makeEditor();
    editor.commands.insertResponseBlock(
      { topicId: 't', responseId: 'm', prompt: '', createdAt: '2026-01-01T00:00:00Z', model: 'claude-sonnet-5' },
      [{ type: 'paragraph', content: [{ type: 'text', text: 'Технички опис из чета' }] }],
    );
    const html = buildPrintHtml(editor.getHTML(), settings, 'Doc');
    expect(html).toContain('Технички опис из чета');
    // The caption itself is CSS ::before content this stylesheet never
    // defines — belt-and-braces, the border/spacing chrome is also stripped.
    expect(html).toContain('.flow-response-block { border: none; margin: 0; padding: 0; }');
    editor.destroy();
  });

  it('contains the document content and nothing from the application shell', () => {
    const editor = makeEditor();
    editor.commands.setContent('<h1>Технички опис</h1><p>тело документа</p>');
    const html = buildPrintHtml(editor.getHTML(), settings, 'Doc');

    expect(html).toContain('Технички опис');
    expect(html).toContain('тело документа');

    // What actually prints is the <body>. Assert against that rather than the
    // whole file, so stylesheet comments can't produce false positives.
    const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
    expect(body).toContain('Технички опис');
    for (const chrome of [
      'Nominal Data', 'TOPICS', 'NOMINAL DATA', 'app-chrome', 'menubar',
      'icon-btn', 'ProseMirror', 'Resize', 'thin-scroll', 'Add New Topic',
    ]) {
      expect(body, `print body leaked app chrome: ${chrome}`).not.toContain(chrome);
    }
    editor.destroy();
  });

  it('never carries non-printing character decorations onto paper', () => {
    const editor = makeEditor(EMPTY_DOC, true);
    editor.commands.setContent('<p>one two</p><p>three</p>');
    editor.commands.setNonPrintingChars(true);

    const html = buildPrintHtml(editor.getHTML(), settings, 'Doc');
    // Structurally impossible: decorations live in the view, not the model.
    expect(html).not.toContain('¶');
    expect(html).not.toContain('·');
    // ...and defended again in CSS.
    expect(html).toContain('.npc { display: none !important; }');
    editor.destroy();
  });

  it('applies page size, orientation and per-side margins', () => {
    const html = buildPrintHtml('<p>x</p>', {
      ...settings,
      orientation: 'landscape',
      margins: { top: 10, right: 15, bottom: 20, left: 25 },
    }, 'Doc');
    expect(html).toContain('size: A4 landscape');
    expect(html).toContain('margin: 10mm 15mm 20mm 25mm');
  });

  it('adds page numbering only when enabled', () => {
    expect(buildPrintHtml('<p>x</p>', { ...settings, pageNumbering: true }, 'D'))
      .toContain('counter(page)');
    expect(buildPrintHtml('<p>x</p>', { ...settings, pageNumbering: false }, 'D'))
      .not.toContain('counter(page)');
  });

  it('turns an explicit page break into a real print break', () => {
    const editor = makeEditor();
    editor.commands.setContent('<p>page one</p>');
    editor.commands.setPageBreak();
    const html = buildPrintHtml(editor.getHTML(), settings, 'Doc');
    expect(html).toContain('data-page-break');
    expect(html).toContain('break-after: page');
    editor.destroy();
  });

  it('keeps tables as real tables in print', () => {
    const editor = makeEditor();
    editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
    const html = buildPrintHtml(editor.getHTML(), settings, 'Doc');
    expect(html).toContain('<table');
    expect(html).not.toContain('<img');
    editor.destroy();
  });
});

/* ------------------------------------------------------------------ */
/* Page geometry                                                       */
/* ------------------------------------------------------------------ */

describe('page geometry', () => {
  it('computes A4 portrait at the dimensions the spec names', () => {
    const { width, height } = pageDimensions(DEFAULT_DOCUMENT_SETTINGS);
    expect(Math.round(width)).toBe(794);
    expect(Math.round(height)).toBe(1123);
  });

  it('swaps dimensions for landscape', () => {
    const landscape: DocumentSettings = { ...DEFAULT_DOCUMENT_SETTINGS, orientation: 'landscape' };
    const { width, height } = pageDimensions(landscape);
    expect(Math.round(width)).toBe(1123);
    expect(Math.round(height)).toBe(794);
  });

  it('converts millimetre margins to px at 96dpi', () => {
    expect(Math.round(mmToPx(25))).toBe(94);
  });
});

/* ------------------------------------------------------------------ */
/* Per-document persistence through the store                          */
/* ------------------------------------------------------------------ */

describe('per-document content persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Editor Test'));
  });

  it('keeps separate content for separate documents', () => {
    const store = () => useWorkspaceStore.getState();
    const project = () => store().projects[store().activeProjectId];
    const phaseId = project().activePhaseId;
    const docA = project().activeDocumentId;
    const docB = store().addDocument(phaseId, 'Second');

    const a = makeEditor();
    a.commands.setContent('<p>Document A body</p>');
    store().updateDocumentContent(docA, a.getJSON());

    const b = makeEditor();
    b.commands.setContent('<p>Document B body</p>');
    store().updateDocumentContent(docB, b.getJSON());

    expect(JSON.stringify(store().documents[docA].editorContent)).toContain('Document A body');
    expect(JSON.stringify(store().documents[docB].editorContent)).toContain('Document B body');
    expect(JSON.stringify(store().documents[docA].editorContent)).not.toContain('Document B body');
    a.destroy();
    b.destroy();
  });

  it('restores a document by rehydrating its stored JSON', () => {
    const store = () => useWorkspaceStore.getState();
    const docId = store().projects[store().activeProjectId].activeDocumentId;

    const first = makeEditor();
    first.commands.setContent('<h1>Технички опис</h1><p>тело</p>');
    store().updateDocumentContent(docId, first.getJSON());
    first.destroy();

    const reopened = makeEditor(store().documents[docId].editorContent);
    expect(reopened.getText()).toContain('Технички опис');
    expect(reopened.getJSON().content?.[0].type).toBe('heading');
    reopened.destroy();
  });

  it('persists page settings per document', () => {
    const store = () => useWorkspaceStore.getState();
    const docId = store().projects[store().activeProjectId].activeDocumentId;

    store().updateDocumentSettings(docId, {
      orientation: 'landscape',
      zoom: 1.5,
      showNonPrintingCharacters: true,
      margins: { top: 10, right: 10, bottom: 10, left: 10 },
    });

    const settings = store().documents[docId].settings;
    expect(settings.orientation).toBe('landscape');
    expect(settings.zoom).toBe(1.5);
    expect(settings.showNonPrintingCharacters).toBe(true);
    expect(settings.margins.top).toBe(10);
    // Unrelated settings are preserved by the partial patch.
    expect(settings.pageSize).toBe('A4');
  });
});
