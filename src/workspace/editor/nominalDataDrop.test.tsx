// @vitest-environment jsdom
/**
 * Audit B4 — Nominal Data → document drag-insert, exercised through the real
 * DocumentEditor and a real drop event on the page surface.
 *
 * `insertNominalDataToken` was already unit-tested as a TipTap command, but
 * the audit found nothing in the UI ever called it. A test that calls the
 * command directly would not have caught that, and would not catch it coming
 * back — so these mount the actual component and drop onto the actual page
 * element, which is the seam that was missing.
 *
 * jsdom implements neither `DragEvent` nor `DataTransfer`, and lays nothing
 * out, so `posAtCoords` finds no position and the handler falls back to the
 * end of the document. That fallback is deliberate in the implementation and
 * is what these assert against; caret-accurate placement needs real layout
 * and stays a manual check.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Editor } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { DocumentEditor } from './DocumentEditor';
import { NOMINAL_DATA_DRAG_MIME, serializeNominalDataDragPayload } from '../data/nominalDataDrag';
import { createDocument, createEmptyWorkspace } from '../schema';
import { useWorkspaceStore } from '../useWorkspaceStore';

/** React 18 requires this before `act` is used outside a testing-library harness. */
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type TransferData = Record<string, string>;

function dataTransfer(data: TransferData) {
  return {
    types: Object.keys(data),
    getData: (type: string) => data[type] ?? '',
    setData: () => {},
    dropEffect: 'none',
    effectAllowed: 'all',
  };
}

function fire(
  el: Element,
  type: 'dragover' | 'drop' | 'dragleave',
  data: TransferData,
  init: { altKey?: boolean } = {},
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer(data) });
  Object.defineProperty(event, 'clientX', { value: 120 });
  Object.defineProperty(event, 'clientY', { value: 160 });
  Object.defineProperty(event, 'altKey', { value: init.altKey ?? false });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
}

const FIELD = { fieldId: 'f-1', namespace: 'МЕТА', key: 'Име улице', currentValueText: 'Кнеза Милоша' };

function payload(p: typeof FIELD) {
  return { [NOMINAL_DATA_DRAG_MIME]: serializeNominalDataDragPayload(p) };
}

/** Every node in the document, flattened — tokens are nested inside paragraphs. */
function allNodes(json: JSONContent): JSONContent[] {
  const out: JSONContent[] = [json];
  for (const child of (json.content ?? []) as JSONContent[]) out.push(...allNodes(child));
  return out;
}

function tokens(editor: Editor): JSONContent[] {
  return allNodes(editor.getJSON()).filter((n) => n.type === 'nominalDataToken');
}

let container: HTMLDivElement;
let root: Root;
let editor: Editor | null = null;

/**
 * jsdom ships no layout engine and therefore no `elementFromPoint`, which
 * ProseMirror's `posAtCoords` calls unconditionally. Stub it to report "no
 * element here" so `posAtCoords` returns null and the handler takes its
 * documented fallback (append at the end of the document) instead of throwing
 * on a missing DOM API. Real browsers supply it.
 */
function stubHitTesting() {
  const d = window.document as Document & { elementFromPoint?: unknown; caretRangeFromPoint?: unknown };
  if (typeof d.elementFromPoint !== 'function') d.elementFromPoint = () => null;
  if (typeof d.caretRangeFromPoint !== 'function') d.caretRangeFromPoint = () => null;
}

function mount() {
  stubHitTesting();
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('B4 Drop Test'));
  const doc = createDocument('phase-1', 'Drop target', 0);

  container = window.document.createElement('div');
  window.document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<DocumentEditor document={doc} onEditorReady={(e) => { editor = e; }} />);
  });

  const page = container.querySelector('.flow-page') as HTMLDivElement;
  return { page };
}

beforeEach(() => {
  editor = null;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

describe('DocumentEditor — dropping a Nominal Data field onto the page', () => {
  it('mounts with a live editor and no tokens', () => {
    const { page } = mount();
    expect(page).toBeTruthy();
    expect(editor).not.toBeNull();
    expect(tokens(editor!)).toHaveLength(0);
  });

  it('inserts a live reference token carrying the dragged field identity', () => {
    const { page } = mount();
    fire(page, 'drop', payload(FIELD));

    const found = tokens(editor!);
    expect(found).toHaveLength(1);
    expect(found[0].attrs).toMatchObject({
      fieldId: 'f-1',
      namespace: 'МЕТА',
      key: 'Име улице',
      mode: 'live',
    });
  });

  it('inserts the current value as plain text instead when Alt is held', () => {
    const { page } = mount();
    fire(page, 'drop', payload(FIELD), { altKey: true });

    expect(tokens(editor!)).toHaveLength(0);
    expect(editor!.getText()).toContain('Кнеза Милоша');
  });

  it('ignores a drop carrying an unrelated payload', () => {
    const { page } = mount();
    const event = fire(page, 'drop', { 'text/plain': 'hello' });

    expect(tokens(editor!)).toHaveLength(0);
    expect(editor!.getText()).not.toContain('hello');
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores a drop whose payload shares the MIME type but is malformed', () => {
    const { page } = mount();
    fire(page, 'drop', { [NOMINAL_DATA_DRAG_MIME]: '{"fieldId":""}' });
    expect(tokens(editor!)).toHaveLength(0);
  });

  it('claims the drag and shows the drop affordance only for an accepted payload', () => {
    const { page } = mount();

    const unrelated = fire(page, 'dragover', { 'text/plain': 'x' });
    expect(unrelated.defaultPrevented).toBe(false);
    expect(page.className).not.toContain('ring-2');

    const ours = fire(page, 'dragover', payload(FIELD));
    expect(ours.defaultPrevented).toBe(true);
    expect(page.className).toContain('ring-2');

    fire(page, 'dragleave', {});
    expect(page.className).not.toContain('ring-2');
  });
});
