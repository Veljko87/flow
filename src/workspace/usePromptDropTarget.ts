import { useState } from 'react';
import type { RefObject } from 'react';
import { NOMINAL_DATA_DRAG_MIME, parseNominalDataDragPayload } from './data/nominalDataDrag';

/**
 * Nominal Data → prompt drag-insert (audit B4, spec §13: "Insert a reference
 * token at the exact cursor position… do not append all dropped data
 * blindly to the end"). A plain `<textarea>` can't hold a rich token node,
 * so the placeholder is `{{key}}` / `{{namespace:key}}` text inserted at
 * the cursor — the same syntax the Phase 1 template resolver already used,
 * which is what makes it recognizable rather than inventing new syntax.
 * Resolution against the *current* value happens at send time in the
 * relevant store action (`resolvePromptPlaceholders`), not here — dropping
 * only decides where the placeholder lands.
 */
export function usePromptDropTarget(
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  setPrompt: (updater: (prev: string) => string) => void,
) {
  const [dragOver, setDragOver] = useState(false);

  const onDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(NOMINAL_DATA_DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  };

  const onDragLeave = () => setDragOver(false);

  const onDrop = (e: React.DragEvent) => {
    setDragOver(false);
    const raw = e.dataTransfer.getData(NOMINAL_DATA_DRAG_MIME);
    if (raw === '') return;
    const payload = parseNominalDataDragPayload(raw);
    if (!payload) return;
    e.preventDefault();

    const placeholder = payload.namespace ? `{{${payload.namespace}:${payload.key}}}` : `{{${payload.key}}}`;
    const el = textareaRef.current;
    const start = el?.selectionStart ?? null;
    const end = el?.selectionEnd ?? null;

    setPrompt((prev) => (start === null || end === null ? prev + placeholder : prev.slice(0, start) + placeholder + prev.slice(end)));

    if (el && start !== null) {
      const pos = start + placeholder.length;
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(pos, pos);
      });
    }
  };

  return { dragOver, onDragOver, onDragLeave, onDrop };
}
