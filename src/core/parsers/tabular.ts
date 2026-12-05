import * as XLSX from 'xlsx';
import { decodeCsvBytes, parseCsvMatrix } from './csvHelpers';

/**
 * Decode a spreadsheet (.xlsx/.xls) or CSV buffer once into a 2D matrix while
 * keeping Excel serial numbers intact (`raw: true, cellDates: false`).
 */
export function readTabularMatrix(buffer: ArrayBuffer, fileName: string): unknown[][] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const wb = XLSX.read(buffer, { type: 'array', cellDates: false, raw: true });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    if (!firstSheet) return [];
    return XLSX.utils.sheet_to_json(firstSheet, {
      header: 1,
      raw: true,
      defval: '',
    }) as unknown[][];
  }
  const text = decodeCsvBytes(new Uint8Array(buffer));
  return parseCsvMatrix(text);
}

export function findHeaderRowIndex(
  rows: unknown[][],
  requiredHeaders: readonly string[],
  maxScanRows = 40
): number {
  const limit = Math.min(rows.length, maxScanRows);
  for (let i = 0; i < limit; i++) {
    const cells = (rows[i] ?? []).map((c) => String(c ?? '').trim());
    if (requiredHeaders.every((h) => cells.includes(h))) {
      return i;
    }
  }
  return -1;
}

export function createColumnIndex(headerRow: unknown[]): (name: string) => number {
  const headers = headerRow.map((h) => String(h ?? '').trim());
  return (name: string) => headers.indexOf(name);
}
