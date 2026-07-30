import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  FileDown,
  Hash,
  Printer,
  Sparkles,
  X,
} from 'lucide-react';
import { useEditorStore } from '../../store/useEditorStore';
import { useDocumentInputs, useFlowStore } from '../../store/useFlowStore';
import { SourcePills } from '../shared/SourcePills';
import { PagedPreview } from './PagedPreview';
import { EditorToolbar } from './EditorToolbar';
import { PAGE_BREAK_HTML, editableDomToTemplate, templateToEditableHtml } from './richEditor';
import { computeDocumentRender } from '../../engine/evaluate';
import { buildFilename } from '../../engine/filename';
import { renderTemplateHtml } from '../../engine/template';
import { copilotPost } from '../../engine/copilotClient';
import { exportDocumentDocx, exportDocumentPdf } from '../../export/exportDocuments';
import { toast } from '../../store/useToastStore';
import type { DocumentNodeData } from '../types';

const A4_MM = { width: 210, height: 297 };
const EDITOR_MM_TO_PX = 3;

type Suggestion = { kind: 'insert' | 'fix'; ref: string; replaceRef?: string; reason: string };

/** Mounted once at the app root; renders nothing unless a Document's full-page editor is open. */
export function FullPageEditor() {
  const openId = useEditorStore((s) => s.openDocumentId);
  const close = useEditorStore((s) => s.close);
  const exists = useFlowStore((s) => (openId ? s.nodes.some((n) => n.id === openId) : false));

  useEffect(() => {
    if (openId && !exists) close(); // the node was deleted while the editor was open
  }, [openId, exists, close]);

  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openId, close]);

  if (!openId || !exists) return null;
  return <EditorBody nodeId={openId} onClose={close} />;
}

function EditorBody({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const data = useFlowStore((s) => {
    const n = s.nodes.find((x) => x.id === nodeId);
    return n?.type === 'document' ? n.data : null;
  });
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const inputs = useDocumentInputs(nodeId);

  const ordered = useMemo(() => {
    if (!data) return [];
    const index = new Map(data.order.map((edgeId, i) => [edgeId, i]));
    return [...inputs].sort(
      (a, b) =>
        (index.get(a.edgeId) ?? Number.MAX_SAFE_INTEGER) - (index.get(b.edgeId) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [inputs, data]);

  const render = useMemo(
    () => (data ? computeDocumentRender(inputs, { template: data.template, order: data.order }) : null),
    [inputs, data],
  );
  const previewHtml = useMemo(() => (render ? renderTemplateHtml(render.segments) : ''), [render]);
  const filename = useMemo(
    () => (data && render ? buildFilename(data.filename, render.sources) : 'document'),
    [data, render],
  );

  const editableRef = useRef<HTMLDivElement>(null);
  const lastSynced = useRef<string | null>(null);
  const savedRange = useRef<Range | null>(null);
  const [selectedWrap, setSelectedWrap] = useState<HTMLElement | null>(null);
  const resizeState = useRef<{ img: HTMLImageElement; startY: number; startHeight: number } | null>(null);

  const [assistBusy, setAssistBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  // Push the raw editable DOM back into data.template. Safe to call on every
  // keystroke: the sync-in effect below always skips while this editor is
  // focused, so committing never fights the caret.
  const commit = () => {
    if (!editableRef.current) return;
    const next = editableDomToTemplate(editableRef.current);
    lastSynced.current = next;
    updateNodeData(nodeId, { template: next });
  };

  // Sync data.template -> DOM, but only for changes that didn't originate
  // from this editor's own typing (initial mount, pill insert, upstream
  // image swap, another tab). Never overwrites while the user is focused
  // inside — that's what causes the caret-jumps-to-top bug class.
  useEffect(() => {
    const el = editableRef.current;
    if (!el || !data || !render) return;
    if (lastSynced.current === data.template) return;
    if (document.activeElement && el.contains(document.activeElement)) return;
    el.innerHTML = templateToEditableHtml(data.template, render.options.images ?? {});
    lastSynced.current = data.template;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.template, render?.options.images]);

  if (!data || !render) return null;

  const exec = (command: string, value?: string) => {
    editableRef.current?.focus();
    if (savedRange.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(savedRange.current);
    }
    document.execCommand(command, false, value);
    commit();
  };

  const insertAtCursor = (text: string) => {
    editableRef.current?.focus();
    if (savedRange.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(savedRange.current);
    }
    document.execCommand('insertText', false, text);
    commit();
  };

  const insertPageBreak = () => {
    editableRef.current?.focus();
    document.execCommand('insertHTML', false, PAGE_BREAK_HTML);
    commit();
  };

  const rememberSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editableRef.current?.contains(sel.anchorNode)) {
      savedRange.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const clearImageSelection = () => {
    selectedWrap?.classList.remove('selected');
    setSelectedWrap(null);
  };

  const onEditableClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const wrap = target.closest('.tpl-image-wrap') as HTMLElement | null;
    if (wrap === selectedWrap) return;
    clearImageSelection();
    if (wrap) {
      wrap.classList.add('selected');
      setSelectedWrap(wrap);
    }
  };

  const setImageAlign = (align: 'left' | 'center' | 'right') => {
    if (!selectedWrap) return;
    selectedWrap.setAttribute('data-align', align);
    commit();
  };

  const onResizePointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.dataset.resizeHandle !== 'true') return;
    const wrap = target.closest('.tpl-image-wrap');
    const img = wrap?.querySelector('img');
    if (!img) return;
    e.preventDefault();
    resizeState.current = { img, startY: e.clientY, startHeight: img.getBoundingClientRect().height };
    const onMove = (ev: PointerEvent) => {
      const st = resizeState.current;
      if (!st) return;
      const nextHeight = Math.max(20, Math.round(st.startHeight + (ev.clientY - st.startY)));
      st.img.style.height = `${nextHeight}px`;
      st.img.setAttribute('data-height', String(nextHeight));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      resizeState.current = null;
      commit();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  };

  const onDrop = (e: React.DragEvent) => {
    const text = e.dataTransfer.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    editableRef.current?.focus();
    const withRange = document as unknown as {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const range = withRange.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (range) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    document.execCommand('insertText', false, text);
    commit();
  };

  const runAssist = async () => {
    if (assistBusy) return;
    setAssistBusy(true);
    try {
      const chips = ordered.map((i) => i.name);
      const result = await copilotPost<{ suggestions: Suggestion[] }>('/api/assist', {
        template: data.template,
        available: chips,
        unresolved: [],
      });
      setSuggestions(result.suggestions);
      if (result.suggestions.length === 0) toast.info('Assist: no suggestions — template looks complete.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Document assist failed.');
    } finally {
      setAssistBusy(false);
    }
  };

  const applySuggestion = (s: Suggestion) => {
    if (s.kind === 'fix' && s.replaceRef !== undefined) {
      updateNodeData(nodeId, {
        template: data.template.split(`{{${s.replaceRef}}}`).join(`{{${s.ref}}}`),
      });
    } else {
      updateNodeData(nodeId, { template: `${data.template}{{${s.ref}}}` });
    }
    lastSynced.current = null; // force the DOM to pick up this programmatic change
    setSuggestions((list) => list.filter((x) => x !== s));
  };

  const pageWidthMm = data.orientation === 'portrait' ? A4_MM.width : A4_MM.height;
  const pageHeightMm = data.orientation === 'portrait' ? A4_MM.height : A4_MM.width;

  const setMargin = (side: keyof DocumentNodeData['margins'], v: number) =>
    updateNodeData(nodeId, { margins: { ...data.margins, [side]: v } });

  return (
    <div className="absolute inset-0 z-40 flex flex-col gap-2 bg-(--surface) p-3" data-testid="full-page-editor">
      <div className="flex items-center gap-2">
        <input
          className="field !w-auto flex-1 text-[13px] font-semibold"
          value={data.name}
          placeholder="Document name"
          onChange={(e) => updateNodeData(nodeId, { name: e.target.value })}
        />
        <button
          className="list-item cursor-pointer transition-colors hover:text-accent"
          disabled={assistBusy}
          onClick={() => void runAssist()}
        >
          <Sparkles size={12} /> assist
        </button>
        <button className="list-item cursor-pointer transition-colors hover:text-accent" onClick={() => void exportDocumentDocx(nodeId)}>
          <FileDown size={12} /> DOCX
        </button>
        <button className="list-item cursor-pointer transition-colors hover:text-accent" onClick={() => exportDocumentPdf(nodeId)}>
          <Printer size={12} /> PDF
        </button>
        <button className="icon-btn" title="Close (Esc)" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {suggestions.map((s, i) => (
            <button key={i} className="var-chip" title={s.reason} onClick={() => applySuggestion(s)}>
              {s.kind === 'fix' ? `fix → {{${s.ref}}}` : `+ {{${s.ref}}}`}
            </button>
          ))}
        </div>
      )}

      <EditorToolbar
        fontFamily={data.fontFamily}
        fontSize={data.fontSize}
        onFontFamily={(f) => updateNodeData(nodeId, { fontFamily: f })}
        onFontSize={(s) => updateNodeData(nodeId, { fontSize: s })}
        exec={exec}
        onInsertPageBreak={insertPageBreak}
      />

      <div className="glass flex flex-wrap items-center gap-3 rounded-2xl p-2 text-[10px]">
        <label className="flex items-center gap-1.5">
          <span className="cfg-label">page</span>
          <select
            className="field !w-24"
            value={data.orientation}
            onChange={(e) =>
              updateNodeData(nodeId, { orientation: e.target.value as DocumentNodeData['orientation'] })
            }
          >
            <option value="portrait">portrait</option>
            <option value="landscape">landscape</option>
          </select>
        </label>
        <span className="font-mono text-ink-3">
          A4 · {pageWidthMm} × {pageHeightMm} mm
        </span>
        {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
          <label key={side} className="flex items-center gap-1">
            <span className="cfg-label">{side}</span>
            <input
              type="number"
              className="field field-mono !w-14"
              value={data.margins[side]}
              onChange={(e) => setMargin(side, Number(e.target.value) || 0)}
            />
          </label>
        ))}
        <label className="flex items-center gap-1.5">
          <Hash size={11} className="text-ink-3" />
          <span className="cfg-label">page numbers</span>
          <input
            type="checkbox"
            checked={data.pageNumbering}
            onChange={(e) => updateNodeData(nodeId, { pageNumbering: e.target.checked })}
          />
        </label>
      </div>

      <SourcePills
        items={ordered}
        template={data.template}
        onReorder={(edgeIds) => updateNodeData(nodeId, { order: edgeIds })}
        onInsert={insertAtCursor}
      />

      <div className="grid min-h-0 flex-1 grid-cols-2 gap-3">
        <div className="flex min-h-0 flex-col gap-1">
          <span className="cfg-label px-1">editable</span>
          <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-slate-900/10 p-4">
            {selectedWrap && (
              <div className="glass mb-2 flex w-fit items-center gap-1 rounded-xl p-1">
                <button className="icon-btn !p-1.5" title="Align left" onClick={() => setImageAlign('left')}>
                  <AlignLeft size={12} />
                </button>
                <button className="icon-btn !p-1.5" title="Align center" onClick={() => setImageAlign('center')}>
                  <AlignCenter size={12} />
                </button>
                <button className="icon-btn !p-1.5" title="Align right" onClick={() => setImageAlign('right')}>
                  <AlignRight size={12} />
                </button>
              </div>
            )}
            <div
              ref={editableRef}
              className="doc-preview mx-auto shadow-[0_2px_10px_rgba(0,0,0,0.15)]"
              contentEditable
              suppressContentEditableWarning
              style={{
                width: pageWidthMm * EDITOR_MM_TO_PX,
                minHeight: pageHeightMm * EDITOR_MM_TO_PX,
                padding: `${data.margins.top * EDITOR_MM_TO_PX}px ${data.margins.right * EDITOR_MM_TO_PX}px ${data.margins.bottom * EDITOR_MM_TO_PX}px ${data.margins.left * EDITOR_MM_TO_PX}px`,
                fontFamily: data.fontFamily,
                fontSize: data.fontSize,
              }}
              onInput={commit}
              onBlur={rememberSelection}
              onKeyUp={rememberSelection}
              onMouseUp={rememberSelection}
              onClick={onEditableClick}
              onPointerDown={onResizePointerDown}
              onDrop={onDrop}
              onDragOver={(e) => e.preventDefault()}
            />
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-1">
          <span className="cfg-label px-1">preview · {filename}</span>
          <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-slate-900/10 p-4">
            <PagedPreview
              html={previewHtml}
              orientation={data.orientation}
              margins={data.margins}
              pageNumbering={data.pageNumbering}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
