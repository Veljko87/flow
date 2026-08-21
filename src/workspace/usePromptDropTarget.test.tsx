// @vitest-environment jsdom
/**
 * Audit B4 — Nominal Data → prompt drag-insert, exercised through real DOM
 * drag events rather than by calling the handlers directly.
 *
 * The payload helpers already had unit tests; what was missing was any test
 * that fails when the drop *handler* stops doing its job. These render a
 * component that wires `usePromptDropTarget` exactly as TopicChatView does,
 * then dispatch genuine `dragover` / `drop` events at React's root listener.
 *
 * jsdom implements neither `DragEvent` nor `DataTransfer`, so the transfer
 * object is a stand-in carrying only the surface the handler actually uses
 * (`types`, `getData`, `dropEffect`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { usePromptDropTarget } from './usePromptDropTarget';
import { NOMINAL_DATA_DRAG_MIME, serializeNominalDataDragPayload } from './data/nominalDataDrag';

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

function fire(el: Element, type: 'dragover' | 'drop' | 'dragleave', data: TransferData) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer(data) });
  Object.defineProperty(event, 'clientX', { value: 10 });
  Object.defineProperty(event, 'clientY', { value: 10 });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
}

/** Mirrors TopicChatView's wiring: ref on the textarea, handlers on it, ring class on the shell. */
function Harness({ initial = '', caret }: { initial?: string; caret?: number }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [prompt, setPrompt] = useState(initial);
  const drop = usePromptDropTarget(ref, setPrompt);
  return (
    <div data-testid="shell" className={drop.dragOver ? 'ring-2' : ''}>
      <textarea
        data-testid="prompt"
        ref={(el) => {
          ref.current = el;
          if (el && caret !== undefined) el.setSelectionRange(caret, caret);
        }}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onDragOver={drop.onDragOver}
        onDragLeave={drop.onDragLeave}
        onDrop={drop.onDrop}
      />
    </div>
  );
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(ui: React.ReactElement) {
  container = window.document.createElement('div');
  window.document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(ui);
  });
  const prompt = container.querySelector('[data-testid="prompt"]') as HTMLTextAreaElement;
  const shell = container.querySelector('[data-testid="shell"]') as HTMLDivElement;
  return { prompt, shell };
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const FIELD = { fieldId: 'f-1', namespace: 'МЕТА', key: 'Име улице', currentValueText: 'Кнеза Милоша' };
const BARE = { fieldId: 'f-2', namespace: '', key: 'Спратност', currentValueText: 'П+2' };

function payload(p: typeof FIELD) {
  return { [NOMINAL_DATA_DRAG_MIME]: serializeNominalDataDragPayload(p) };
}

describe('usePromptDropTarget — dropping a Nominal Data field into a prompt', () => {
  it('inserts a namespaced placeholder at the caret, not at the end', () => {
    const { prompt } = render(<Harness initial="Опиши  за инвеститора." caret={6} />);
    prompt.setSelectionRange(6, 6);   // between the two spaces: 'Опиши ' is 6 chars
    fire(prompt, 'drop', payload(FIELD));
    expect(prompt.value).toBe('Опиши {{МЕТА:Име улице}} за инвеститора.');
  });

  it('replaces the selected range rather than inserting beside it', () => {
    const { prompt } = render(<Harness initial="Опиши ЦИЉ за инвеститора." />);
    prompt.setSelectionRange(6, 9);
    fire(prompt, 'drop', payload(FIELD));
    expect(prompt.value).toBe('Опиши {{МЕТА:Име улице}} за инвеститора.');
  });

  it('omits the namespace prefix for a field that has none', () => {
    const { prompt } = render(<Harness />);
    prompt.setSelectionRange(0, 0);
    fire(prompt, 'drop', payload(BARE));
    expect(prompt.value).toBe('{{Спратност}}');
  });

  it('ignores a drop carrying an unrelated payload, leaving the prompt untouched', () => {
    const { prompt } = render(<Harness initial="netaknuto" />);
    const event = fire(prompt, 'drop', { 'text/plain': 'hello' });
    expect(prompt.value).toBe('netaknuto');
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores a drop whose payload shares the MIME type but is malformed', () => {
    const { prompt } = render(<Harness initial="netaknuto" />);
    fire(prompt, 'drop', { [NOMINAL_DATA_DRAG_MIME]: 'not json' });
    expect(prompt.value).toBe('netaknuto');
  });

  it('claims the drag and shows the drop affordance only for a Nominal Data drag', () => {
    const { prompt, shell } = render(<Harness />);

    const unrelated = fire(prompt, 'dragover', { 'text/plain': 'x' });
    expect(unrelated.defaultPrevented).toBe(false);
    expect(shell.className).not.toContain('ring-2');

    const ours = fire(prompt, 'dragover', payload(FIELD));
    expect(ours.defaultPrevented).toBe(true);
    expect(shell.className).toContain('ring-2');

    fire(prompt, 'dragleave', {});
    expect(shell.className).not.toContain('ring-2');
  });
});
