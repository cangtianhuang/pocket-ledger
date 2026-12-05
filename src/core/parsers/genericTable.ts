import { normalizeDateTimeString, parseCents } from '../money';
import type { Direction, GenericColumnMapping, ParseResult, SourceRecord, TablePreview } from '../types';
import { readTabularMatrix } from './tabular';

export function readTableMatrix(buffer: ArrayBuffer, fileName: string): string[][] {
  return readTabularMatrix(buffer, fileName).map((row) =>
    (row ?? []).map((cell) => String(cell ?? '').trim())
  );
}

export function previewGenericTable(buffer: ArrayBuffer, fileName: string): TablePreview {
  const matrix = readTableMatrix(buffer, fileName).filter((row) => row.some((c) => c !== ''));
  let headerRowIndex = 0;
  let datetimeCol = 0;
  let amountCol = 1;
  let outflowCol: number | undefined;
  let inflowCol: number | undefined;
  let directionCol: number | undefined;
  let counterpartyCol: number | undefined;
  let descriptionCol: number | undefined;
  let accountCol: number | undefined;
  let categoryCol: number | undefined;

  for (let i = 0; i < Math.min(matrix.length, 30); i++) {
    const row = matrix[i];
    if (row.filter(Boolean).length < 2) continue;
    const joined = row.join(' ');
    if (/时间|日期|date/i.test(joined) && /金额|amount|支出|收入|借方|贷方/i.test(joined)) {
      headerRowIndex = i;
      row.forEach((cell, idx) => {
        const c = cell.toLowerCase();
        if (/时间|日期|date/.test(c)) datetimeCol = idx;
        else if (/支出金额|借方|outflow|debit|付款金额/.test(c)) outflowCol = idx;
        else if (/收入金额|贷方|inflow|credit|收款金额/.test(c)) inflowCol = idx;
        else if (/金额|amount/.test(c)) amountCol = idx;
        else if (/收\/支|收支|方向|type|direction/.test(c)) directionCol = idx;
        else if (/商户|对方|payee|merchant/.test(c)) counterpartyCol = idx;
        else if (/说明|商品|摘要|备注|desc|note|memo/.test(c)) descriptionCol = idx;
        else if (/账户|卡|方式|account/.test(c)) accountCol = idx;
        else if (/分类|类别|category/.test(c)) categoryCol = idx;
      });
      break;
    }
  }

  return {
    fileName,
    rows: matrix.slice(0, 40),
    suggestedMapping: {
      headerRowIndex,
      datetimeCol,
      amountCol,
      outflowCol,
      inflowCol,
      directionCol,
      counterpartyCol,
      descriptionCol,
      accountCol,
      categoryCol,
      expenseKeyword: '支出',
      incomeKeyword: '收入',
    },
  };
}

export function parseGenericTable(
  buffer: ArrayBuffer,
  fileName: string,
  mapping: GenericColumnMapping
): ParseResult {
  const matrix = readTableMatrix(buffer, fileName).filter((row) => row.some((c) => c !== ''));
  const headerRow = matrix[mapping.headerRowIndex] ?? [];
  const amountHeader = (headerRow[mapping.amountCol] ?? '').toLowerCase();
  const amountHeaderImpliesExpense = /支出|消费|扣款|付款|outflow|debit/.test(amountHeader);
  const hasDualCols = mapping.outflowCol !== undefined || mapping.inflowCol !== undefined;

  const records: Omit<SourceRecord, 'batchId'>[] = [];
  let skippedCount = 0;

  for (let r = mapping.headerRowIndex + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.length === 0) continue;

    const parsedTime = normalizeDateTimeString(row[mapping.datetimeCol] ?? '');
    if (!parsedTime) {
      skippedCount++;
      continue;
    }

    let amountCents = 0;
    let direction: Direction = 'expense';

    if (hasDualCols) {
      const outCents =
        mapping.outflowCol !== undefined ? Math.abs(parseCents(row[mapping.outflowCol])) : 0;
      const inCents =
        mapping.inflowCol !== undefined ? Math.abs(parseCents(row[mapping.inflowCol])) : 0;
      if (outCents > 0) {
        amountCents = outCents;
        direction = 'expense';
      } else if (inCents > 0) {
        amountCents = inCents;
        direction = 'income';
      } else {
        skippedCount++;
        continue;
      }
    } else {
      const rawSigned = parseCents(row[mapping.amountCol]);
      amountCents = Math.abs(rawSigned);
      if (amountCents === 0) {
        skippedCount++;
        continue;
      }
      direction =
        rawSigned < 0
          ? 'expense'
          : amountHeaderImpliesExpense
            ? 'expense'
            : 'income';
    }

    if (mapping.directionCol !== undefined) {
      const dVal = (row[mapping.directionCol] ?? '').trim();
      const expKw = mapping.expenseKeyword || '支出';
      const incKw = mapping.incomeKeyword || '收入';
      if (dVal.includes('退')) direction = 'refund';
      else if (dVal.includes('转') || dVal.includes('不计')) direction = 'transfer';
      else if (dVal.includes(incKw) || dVal.toLowerCase() === 'income') direction = 'income';
      else if (dVal.includes(expKw) || dVal.toLowerCase() === 'expense') direction = 'expense';
    }

    const signedCents =
      direction === 'expense' ? -amountCents : direction === 'transfer' ? 0 : amountCents;
    const counterparty =
      mapping.counterpartyCol !== undefined
        ? (row[mapping.counterpartyCol] ?? '').trim() || '通用导入商户'
        : '通用导入商户';
    const description =
      mapping.descriptionCol !== undefined ? (row[mapping.descriptionCol] ?? '').trim() : '';
    const accountName =
      mapping.accountCol !== undefined
        ? (row[mapping.accountCol] ?? '').trim() || '通用导入账户'
        : '通用导入账户';
    const platformCategory =
      mapping.categoryCol !== undefined ? (row[mapping.categoryCol] ?? '').trim() : undefined;

    const fingerprint = `generic:${fileName}:${parsedTime.datetime}:${signedCents}:${counterparty}:${r}`;

    records.push({
      fingerprint,
      source: 'generic',
      datetime: parsedTime.datetime,
      dateOnly: parsedTime.dateOnly,
      direction,
      amountCents,
      signedCents,
      accountName,
      counterparty,
      description,
      platformCategory,
      rawSummary: row.join(' | '),
    });
  }

  return {
    source: 'generic',
    records,
    skippedCount,
    warnings: [],
  };
}
