import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { TableValue } from './types';

function isNumeric(cell: unknown): boolean {
  if (typeof cell === 'number') return Number.isFinite(cell);
  const s = String(cell ?? '').trim();
  return s !== '' && !Number.isNaN(Number(s));
}

/** Build a TableValue from raw rows: first row = headers, column types inferred. */
export function tableFromRows(raw: readonly unknown[][]): TableValue {
  const grid = raw.filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''));
  if (grid.length === 0) return { columns: [], rows: [] };
  const [head, ...body] = grid;
  const columns = head.map((cell, i) => {
    const name = String(cell ?? '').trim() || `col${i + 1}`;
    const numeric =
      body.length > 0 &&
      body.every((row) => String(row[i] ?? '').trim() === '' || isNumeric(row[i]));
    return { name, type: numeric ? ('number' as const) : ('string' as const) };
  });
  const rows = body.map((row) =>
    columns.map((col, i) => {
      const cell = row[i];
      if (col.type === 'number' && isNumeric(cell)) return Number(cell);
      return typeof cell === 'number' ? cell : String(cell ?? '');
    }),
  );
  return { columns, rows };
}

export function parseCsvTable(text: string): TableValue {
  const result = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  if (result.errors.length > 0) {
    throw new Error(`CSV parse error: ${result.errors[0].message}`);
  }
  return tableFromRows(result.data);
}

export function parseXlsxTable(buffer: ArrayBuffer): TableValue {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('Workbook has no sheets');
  const raw = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
    header: 1,
    defval: '',
  });
  return tableFromRows(raw);
}

/** Parse an uploaded .csv/.xlsx/.xls file into a TableValue. */
export async function parseTableFile(file: File): Promise<TableValue> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    return parseCsvTable(await file.text());
  }
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    return parseXlsxTable(await file.arrayBuffer());
  }
  throw new Error('Unsupported file type — use .csv or .xlsx');
}

/**
 * Key-value import for Data nodes (Apps Script style: columns A/B, no header
 * row). Rows with an empty first cell are skipped.
 */
export function parseKeyValueRows(rows: readonly unknown[][]): { key: string; value: string }[] {
  const pairs: { key: string; value: string }[] = [];
  for (const row of rows) {
    const key = String(row[0] ?? '').trim();
    if (key === '') continue;
    pairs.push({ key, value: String(row[1] ?? '') });
  }
  return pairs;
}

/** Raw grid (headers NOT stripped) from a CSV/XLSX file — for key-value import. */
export async function parseRawGrid(file: File): Promise<unknown[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    const result = Papa.parse<string[]>((await file.text()).trim(), { skipEmptyLines: true });
    return result.data;
  }
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('Workbook has no sheets');
  return XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, defval: '' });
}
