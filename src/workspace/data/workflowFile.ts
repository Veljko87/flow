import type { WorkflowDefinition } from './workflow';

/** Triggers a browser download of a workflow definition as a `.json` file — no server round-trip needed. */
export function downloadWorkflowFile(definition: WorkflowDefinition): void {
  const blob = new Blob([JSON.stringify(definition, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${definition.name.trim() || 'workflow'}.fluxdoc-workflow.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Reads a File as JSON. Rejects (never throws synchronously) on a read or parse failure — the caller decides how to surface it. */
export function readWorkflowFile(file: File): Promise<unknown> {
  return file.text().then((text) => JSON.parse(text));
}
