import { sanitizeFilename } from '../engine/filename';
import { triggerDownload } from '../export/docx';
import { deserializeWorkflow, serializeWorkflow } from './workflowSchema';
import type { WorkflowFile } from './workflowSchema';
import { useFlowStore } from './useFlowStore';
import { toast } from './useToastStore';

/** Serialize the current canvas into a WorkflowFile. */
export function currentWorkflowFile(name: string): WorkflowFile {
  const { nodes, edges } = useFlowStore.getState();
  return serializeWorkflow(name, nodes, edges);
}

/** Download the current canvas as a portable .fluxdoc file. */
export function exportFluxdoc(name: string): void {
  const file = currentWorkflowFile(name);
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `${sanitizeFilename(name) || 'workflow'}.fluxdoc`);
  toast.info(`Workflow exported as ${sanitizeFilename(name) || 'workflow'}.fluxdoc`);
}

/** Load a WorkflowFile (from library or import) onto the canvas. */
export function loadWorkflowFile(file: WorkflowFile | unknown): boolean {
  try {
    const { file: parsed, nodes, edges, missingPacks } = deserializeWorkflow(file);
    useFlowStore.getState().loadGraph(nodes, edges);
    if (missingPacks.length > 0) {
      toast.error(
        `Workflow references function packs not installed here: ${missingPacks.join(', ')}. Formulas using them will show errors.`,
      );
    }
    const reupload = nodes.some(
      (n) => n.type === 'imageLibrary' && n.data.images.some((img) => img.src === ''),
    );
    if (reupload) {
      toast.info('Image blobs are stored by reference — re-upload images in the Images node(s).');
    }
    if (parsed.requiredInputs.length > 0) {
      toast.info(
        `Loaded "${parsed.name}". Fill in: ${parsed.requiredInputs
          .slice(0, 6)
          .map((r) => `${r.namespace}:${r.key}`)
          .join(', ')}${parsed.requiredInputs.length > 6 ? '…' : ''}`,
      );
    } else {
      toast.info(`Loaded "${parsed.name}".`);
    }
    return true;
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Import failed.');
    return false;
  }
}

/** Read + import a .fluxdoc file picked by the user. */
export async function importFluxdocFile(file: File): Promise<void> {
  try {
    const text = await file.text();
    loadWorkflowFile(JSON.parse(text));
  } catch (err) {
    toast.error(err instanceof Error ? `Import failed: ${err.message}` : 'Import failed.');
  }
}
