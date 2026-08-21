// @vitest-environment jsdom
/**
 * Audit B4 — the drag *source*: the grip handle on a Nominal Data row.
 *
 * The two drop targets are tested separately; without this, all three could
 * pass while the feature stays unreachable, because nothing would ever put a
 * payload on the dataTransfer. This mounts the real sheet and starts a real
 * `dragstart` on the handle, asserting the payload it writes is exactly what
 * the drop targets parse.
 *
 * jsdom has no `DataTransfer`, so the stand-in records `setData` calls.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NominalDataSheet } from './NominalDataSheet';
import { NOMINAL_DATA_DRAG_MIME, parseNominalDataDragPayload } from '../data/nominalDataDrag';
import { createEmptyWorkspace } from '../schema';
import { useWorkspaceStore } from '../useWorkspaceStore';

/** React 18 requires this before `act` is used outside a testing-library harness. */
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function recordingTransfer() {
  const written: Record<string, string> = {};
  return {
    written,
    transfer: {
      types: [] as string[],
      getData: (type: string) => written[type] ?? '',
      setData: (type: string, value: string) => {
        written[type] = value;
      },
      dropEffect: 'none',
      effectAllowed: 'none',
    },
  };
}

let container: HTMLDivElement;
let root: Root;

function mount(field: { key: string; namespace?: string }) {
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('B4 Drag Source Test'));
  const fieldId = useWorkspaceStore.getState().addFieldDefinition({
    key: field.key,
    sectionKey: 'project',
    namespace: field.namespace,
  });

  container = window.document.createElement('div');
  window.document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<NominalDataSheet />);
  });
  return { fieldId };
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

/** The grip handle is the only draggable element on a field row. */
function dragHandles() {
  return Array.from(container.querySelectorAll('[draggable="true"]'));
}

function startDrag(handle: Element) {
  const { written, transfer } = recordingTransfer();
  const event = new Event('dragstart', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: transfer });
  act(() => {
    handle.dispatchEvent(event);
  });
  return { written, transfer };
}

describe('NominalDataSheet — a field row is a drag source', () => {
  it('renders a draggable handle for the field', () => {
    mount({ key: 'Име улице', namespace: 'МЕТА' });
    expect(dragHandles().length).toBeGreaterThan(0);
  });

  it('writes a payload the drop targets can parse, carrying the field identity', () => {
    const { fieldId } = mount({ key: 'Име улице', namespace: 'МЕТА' });
    const { written, transfer } = startDrag(dragHandles()[0]);

    const raw = written[NOMINAL_DATA_DRAG_MIME];
    expect(raw).toBeDefined();

    const payload = parseNominalDataDragPayload(raw);
    expect(payload).not.toBeNull();
    expect(payload).toMatchObject({ fieldId, namespace: 'МЕТА', key: 'Име улице' });
    expect(transfer.effectAllowed).toBe('copy');
  });

  it('carries an empty namespace for a field that has none, not the string "undefined"', () => {
    mount({ key: 'Спратност' });
    const { written } = startDrag(dragHandles()[0]);

    const payload = parseNominalDataDragPayload(written[NOMINAL_DATA_DRAG_MIME]);
    expect(payload?.namespace).toBe('');
    expect(payload?.key).toBe('Спратност');
  });
});
