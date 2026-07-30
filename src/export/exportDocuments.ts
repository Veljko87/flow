import { computeDocumentRender } from '../engine/evaluate';
import { buildFilename } from '../engine/filename';
import { renderTemplateHtml } from '../engine/template';
import { getDocumentInputs, useFlowStore } from '../store/useFlowStore';
import { toast } from '../store/useToastStore';
import { docxBlob, triggerDownload } from './docx';
import { printDocument } from './pdf';

function documentRender(nodeId: string) {
  const node = useFlowStore.getState().nodes.find((n) => n.id === nodeId);
  if (!node || node.type !== 'document') return null;
  const render = computeDocumentRender(getDocumentInputs(nodeId), node.data);
  const filename = buildFilename(node.data.filename, render.sources);
  return { node, render, filename };
}

export async function exportDocumentDocx(nodeId: string): Promise<string | null> {
  const prepared = documentRender(nodeId);
  if (!prepared) return null;
  const { node, render, filename } = prepared;
  const blob = await docxBlob(render.segments, {
    orientation: node.data.orientation,
    margins: node.data.margins,
    fontFamily: node.data.fontFamily,
    fontSize: node.data.fontSize,
  });
  triggerDownload(blob, `${filename}.docx`);
  return filename;
}

export function exportDocumentPdf(nodeId: string): void {
  const prepared = documentRender(nodeId);
  if (!prepared) return;
  const { node, render, filename } = prepared;
  printDocument(renderTemplateHtml(render.segments), {
    orientation: node.data.orientation,
    margins: node.data.margins,
    fontFamily: node.data.fontFamily,
    fontSize: node.data.fontSize,
    pageNumbering: node.data.pageNumbering,
    filename,
  });
}

/** Canvas-level batch export: every Document node → one DOCX, filename-built. */
export async function exportAllDocuments(): Promise<string[]> {
  const documents = useFlowStore.getState().nodes.filter((n) => n.type === 'document');
  if (documents.length === 0) {
    toast.info('No Document nodes on the canvas.');
    return [];
  }
  const names: string[] = [];
  for (const doc of documents) {
    const name = await exportDocumentDocx(doc.id);
    if (name !== null) names.push(name);
  }
  toast.info(`Exported ${names.length} document(s): ${names.join(', ')}`);
  return names;
}
