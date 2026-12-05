import type { BillSource, ParseResult } from '../types';
import type { PdfTextItem } from './pdfLoader';

/**
 * Extension seam for CSV / Excel statement adapters.
 * Register additional adapters via `createParserRegistry({ tableAdapters: [...] })`.
 */
export interface TableStatementAdapter {
  readonly source: BillSource;
  readonly name: string;
  readonly requiredHeaders: readonly string[];
  matches(matrix: unknown[][]): boolean;
  parseMatrix(matrix: unknown[][]): ParseResult;
}

/**
 * Extension seam for PDF bank statement adapters.
 * Register additional bank PDF adapters via `createParserRegistry({ pdfAdapters: [...] })`.
 */
export interface PdfStatementAdapter {
  readonly source: BillSource;
  readonly name: string;
  matches(pages: PdfTextItem[][]): boolean;
  parsePages(pages: PdfTextItem[][]): ParseResult;
}

export interface ParserRegistry {
  readonly tableAdapters: readonly TableStatementAdapter[];
  readonly pdfAdapters: readonly PdfStatementAdapter[];
}
