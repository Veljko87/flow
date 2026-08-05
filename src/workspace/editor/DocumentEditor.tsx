import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { buildExtensions, EMPTY_DOC } from './extensions';
import { NonPrintingChars } from './nonPrintingChars';
import { mmToPx, pageDimensions } from './pageDimensions';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { RESPONSE_DRAG_MIME } from '../components/TopicChatView';
import { NOMINAL_DATA_DRAG_MIME, parseNominalDataDragPayload } from '../data/nominalDataDrag';
import type { FlowDocument } from '../schema';

/**
 * Is this content effectively empty? Used to decide whether a document that
 * has never been opened should import its migrated Phase 1 template.
 */
function isEmptyContent(content: unknown): boolean {
  if (content === null || content === undefined) return true;
  if (typeof content !== 'object') return true;
  const doc = content as JSONContent;
  if (!Array.isArray(doc.content) || doc.content.length === 0) return true;
  return doc.content.every(
    (node) => node.type === 'paragraph' && (!node.content || node.content.length === 0),
  );
}

type DocumentEditorProps = {
  document: FlowDocument;
  onEditorReady: (editor: Editor | null) => void;
};

/**
 * The centre document surface.
 *
 * Content lives in the workspace store as structured JSON, one blob per
 * document. Switching documents remounts the editor (keyed by document id),
 * which is what makes "save the current document, restore the selected one"
 * correct by construction rather than by careful sequencing.
 */
export function DocumentEditor({ document: doc, onEditorReady }: DocumentEditorProps) {
  const updateDocumentContent = useWorkspaceStore((s) => s.updateDocumentContent);
  const insertTopicMessageAtPosition = useWorkspaceStore((s) => s.insertTopicMessageAtPosition);
  /** Drag-over affordance (§13: "valid targets receive a thin blue outline") — shared by both accepted drag sources. */
  const [pageDragOver, setPageDragOver] = useState(false);

  /** Latest doc id in a ref so the debounced save never writes to a stale document. */
  const docIdRef = useRef(doc.id);
  docIdRef.current = doc.id;

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Last JSON produced by the editor, captured eagerly on every update.
   *
   * Teardown must never call `editor.getJSON()`: switching documents makes
   * `useEditor` destroy the old instance, and reading state off a destroyed
   * TipTap editor throws — which previously blanked the whole centre pane.
   * Holding the value here means the flush-on-unmount path touches no editor
   * at all.
   */
  const pendingJson = useRef<JSONContent | null>(null);

  const initialContent = useMemo<JSONContent>(() => {
    if (!isEmptyContent(doc.editorContent)) return doc.editorContent as JSONContent;
    // Otherwise start from a valid empty document. A migrated Phase 1 template,
    // if any, is parsed in and persisted by the effect below — starting from a
    // structurally valid doc avoids handing ProseMirror an empty content array.
    return EMPTY_DOC as unknown as JSONContent;
  }, [doc.editorContent]);

  /** Persist the last captured JSON immediately, without touching the editor. */
  const flushPending = useCallback(() => {
    if (saveTimer.current !== null) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (pendingJson.current !== null) {
      updateDocumentContent(docIdRef.current, pendingJson.current);
      pendingJson.current = null;
    }
  }, [updateDocumentContent]);

  const editor = useEditor(
    {
      extensions: [
        ...buildExtensions(),
        NonPrintingChars.configure({ visible: doc.settings.showNonPrintingCharacters }),
      ],
      content: initialContent,
      editorProps: {
        attributes: {
          class: 'flow-prose focus:outline-none',
          'aria-label': `Document: ${doc.name}`,
        },
      },
      onUpdate: ({ editor: e }) => {
        // Capture eagerly so the value survives the editor being destroyed.
        pendingJson.current = e.getJSON();
        const documentId = docIdRef.current;
        if (saveTimer.current !== null) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          saveTimer.current = null;
          if (pendingJson.current !== null) {
            updateDocumentContent(documentId, pendingJson.current);
            pendingJson.current = null;
          }
        }, 400);
      },
      // Switching documents blurs first, so this is the main "save now" hook.
      onBlur: () => flushPending(),
    },
    // Remount per document — see component doc comment.
    [doc.id],
  );

  // Import a migrated Phase 1 template on first open, then persist it as JSON
  // so the raw HTML is only ever parsed once.
  useEffect(() => {
    // `isDestroyed` matters here: switching documents tears down the previous
    // editor, and effects can still fire holding that stale reference. Reading
    // `.commands` off a destroyed editor throws and blanks the whole pane.
    if (!editor || editor.isDestroyed) return;
    if (!isEmptyContent(doc.editorContent)) return;
    const legacy = doc.legacyTemplate;
    if (typeof legacy !== 'string' || legacy.trim() === '') return;
    editor.commands.setContent(legacy, { emitUpdate: false });
    updateDocumentContent(doc.id, editor.getJSON());
  }, [editor, doc.id, doc.editorContent, doc.legacyTemplate, updateDocumentContent]);

  // Keep the decoration plugin in step with the persisted view preference.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.commands.setNonPrintingChars(doc.settings.showNonPrintingCharacters);
  }, [editor, doc.settings.showNonPrintingCharacters]);

  useEffect(() => {
    onEditorReady(editor);
    return () => onEditorReady(null);
  }, [editor, onEditorReady]);

  // Never lose the tail of a typing burst when the document switches or the
  // component unmounts mid-debounce. Deliberately depends only on `flushPending`
  // — it reads the captured ref, never the (possibly destroyed) editor.
  useEffect(() => flushPending, [flushPending]);

  // Dragging a Topic Chat response, or a Nominal Data field, onto the page
  // (§16/§13). Only a drag carrying one of these two payloads is accepted —
  // anything else (a native file, plain text from elsewhere) falls through
  // to the browser's own handling, which is what "invalid targets are
  // visibly rejected" means here: no outline, no custom drop behaviour.
  const onPageDragOver = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(RESPONSE_DRAG_MIME) && !e.dataTransfer.types.includes(NOMINAL_DATA_DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setPageDragOver(true);
  }, []);

  const onPageDragLeave = useCallback(() => setPageDragOver(false), []);

  const onPageDrop = useCallback(
    (e: React.DragEvent) => {
      setPageDragOver(false);
      if (!editor || editor.isDestroyed) return;

      const fieldPayloadRaw = e.dataTransfer.getData(NOMINAL_DATA_DRAG_MIME);
      const fieldPayload = fieldPayloadRaw === '' ? null : parseNominalDataDragPayload(fieldPayloadRaw);
      if (fieldPayload) {
        e.preventDefault();
        const coords = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
        const pos = coords ? coords.pos : editor.state.doc.content.size;
        // Default: a live reference token (spec §13's stated default).
        // Alt held during the drop: the current value as plain, editable text.
        if (e.altKey) {
          editor.chain().focus().insertContentAt(pos, fieldPayload.currentValueText).run();
        } else {
          editor
            .chain()
            .focus()
            .insertContentAt(pos, {
              type: 'nominalDataToken',
              attrs: { fieldId: fieldPayload.fieldId, namespace: fieldPayload.namespace, key: fieldPayload.key, mode: 'live' },
            })
            .run();
        }
        return;
      }

      const messageId = e.dataTransfer.getData(RESPONSE_DRAG_MIME);
      if (messageId === '') return;
      e.preventDefault();
      const coords = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
      const pos = coords ? coords.pos : editor.state.doc.content.size;
      insertTopicMessageAtPosition(messageId, pos);
    },
    [editor, insertTopicMessageAtPosition],
  );

  const { width, height } = pageDimensions(doc.settings);
  const { margins, zoom } = doc.settings;

  return (
    <div
      className="flow-page-scroll flex justify-center"
      style={{ padding: '32px 0' }}
      data-testid="document-surface"
    >
      <div
        style={{
          // Zoom scales the page without touching the stored content.
          transform: `scale(${zoom})`,
          transformOrigin: 'top center',
          width,
        }}
      >
        <div
          className={`page flow-page ${pageDragOver ? 'ring-2 ring-(--accent-border)' : ''}`}
          style={{
            width,
            // A real sheet, not a card that hugs its content. Content beyond one
            // page simply extends the sheet — see the pagination note in the
            // Task B report; explicit page breaks are the reliable mechanism.
            minHeight: height,
            paddingTop: mmToPx(margins.top),
            paddingRight: mmToPx(margins.right),
            paddingBottom: mmToPx(margins.bottom),
            paddingLeft: mmToPx(margins.left),
          }}
          onDragOver={onPageDragOver}
          onDragLeave={onPageDragLeave}
          onDrop={onPageDrop}
        >
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}
