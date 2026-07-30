import Papa from 'papaparse';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseTableFile } from './importTable';
import type { TableValue } from './types';

export type ExtractedFile = {
  fileName: string;
  fileSize: number;
  /** Extracted plain text (CSV serialization for spreadsheets). */
  text: string;
  /** Present for CSV/XLSX so the user can pick the `table` interpretation. */
  table: TableValue | null;
  /** Present for PDFs. */
  pageCount: number | null;
};

/** Serialize a table back to CSV text for context-mode consumption. */
export function tableToCsvText(table: TableValue): string {
  return Papa.unparse({
    fields: table.columns.map((c) => c.name),
    data: table.rows.map((row) => row.map((cell) => String(cell))),
  });
}

export async function extractPdfText(
  buffer: ArrayBuffer,
): Promise<{ text: string; pageCount: number }> {
  // Lazy-load pdfjs so the main bundle stays lean.
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const loadingTask = pdfjs.getDocument({ data: buffer });
  const doc = await loadingTask.promise;
  const pageCount = doc.numPages;
  const pages: string[] = [];
  for (let pageNo = 1; pageNo <= pageCount; pageNo++) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    pages.push(
      content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    );
  }
  await loadingTask.destroy();
  return { text: pages.join('\n\n').trim(), pageCount };
}

/** Extract text (and optionally a table) from a dropped PDF/TXT/MD/CSV/XLSX file. */
export async function extractFile(file: File): Promise<ExtractedFile> {
  const base = { fileName: file.name, fileSize: file.size, table: null, pageCount: null };
  const name = file.name.toLowerCase();

  if (name.endsWith('.pdf')) {
    const { text, pageCount } = await extractPdfText(await file.arrayBuffer());
    if (text === '') {
      throw new Error('No extractable text in this PDF (it may be scanned images).');
    }
    return { ...base, text, pageCount };
  }
  if (name.endsWith('.csv') || name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const table = await parseTableFile(file);
    return { ...base, text: tableToCsvText(table), table };
  }
  if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.markdown')) {
    return { ...base, text: await file.text() };
  }
  throw new Error('Unsupported file type — use PDF, TXT, MD, CSV or XLSX.');
}
