import type { ParseResult } from '../types';
import { alipayAdapter } from './alipay';
import { cmbPdfAdapter } from './cmbPdf';
import { jdAdapter } from './jd';
import { meituanAdapter } from './meituan';
import { extractPdfPages } from './pdfLoader';
import type {
  ParserRegistry,
  PdfStatementAdapter,
  TableStatementAdapter,
} from './registry';
import { readTabularMatrix } from './tabular';
import { wechatAdapter } from './wechat';

export class NeedsManualMappingError extends Error {
  constructor(public readonly fileName: string) {
    super(`文件 "${fileName}" 未匹配到已知账单模板，需手动确认列映射`);
    this.name = 'NeedsManualMappingError';
  }
}

export const DEFAULT_PARSER_REGISTRY: ParserRegistry = {
  tableAdapters: [wechatAdapter, alipayAdapter, jdAdapter, meituanAdapter],
  pdfAdapters: [cmbPdfAdapter],
};

export function createParserRegistry(extra?: {
  tableAdapters?: readonly TableStatementAdapter[];
  pdfAdapters?: readonly PdfStatementAdapter[];
}): ParserRegistry {
  return {
    tableAdapters: [
      ...(extra?.tableAdapters ?? []),
      ...DEFAULT_PARSER_REGISTRY.tableAdapters,
    ],
    pdfAdapters: [
      ...(extra?.pdfAdapters ?? []),
      ...DEFAULT_PARSER_REGISTRY.pdfAdapters,
    ],
  };
}

export async function parseBillFile(
  buffer: ArrayBuffer,
  fileName: string,
  registry: ParserRegistry = DEFAULT_PARSER_REGISTRY
): Promise<ParseResult> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.pdf')) {
    const pages = await extractPdfPages(buffer);
    if (pages.length === 0) {
      throw new Error('PDF 文件内容为空');
    }
    const adapter = registry.pdfAdapters.find((a) => a.matches(pages));
    if (!adapter) {
      throw new Error('未识别到受支持的银行 PDF 流水格式');
    }
    return adapter.parsePages(pages);
  }

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    const matrix = readTabularMatrix(buffer, fileName);
    const adapter = registry.tableAdapters.find((a) => a.matches(matrix));
    if (adapter) {
      return adapter.parseMatrix(matrix);
    }
    throw new NeedsManualMappingError(fileName);
  }

  throw new Error(
    `不支持的文件格式：${fileName}（支持 .xlsx / .xls / .csv / .pdf / .json备份）`
  );
}

export type { ParserRegistry, PdfStatementAdapter, TableStatementAdapter };
export { parseGenericTable, previewGenericTable } from './genericTable';
