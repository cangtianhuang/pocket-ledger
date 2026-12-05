import { normalizeDateTimeString, parseCents } from '../money';
import type { Direction, ParseResult, SourceRecord } from '../types';
import { extractBankAccount } from './accountHelpers';
import type { TableStatementAdapter } from './registry';
import { createColumnIndex, findHeaderRowIndex } from './tabular';

const REQUIRED_HEADERS = [
  '交易时间',
  '交易对方',
  '商品说明',
  '收/支',
  '金额',
  '交易状态',
  '交易订单号',
] as const;

export function isAlipayMatrix(rows: unknown[][]): boolean {
  return findHeaderRowIndex(rows, REQUIRED_HEADERS, 40) >= 0;
}

export function parseAlipayMatrix(matrix: unknown[][]): ParseResult {
  const headerIdx = findHeaderRowIndex(matrix, REQUIRED_HEADERS, 40);
  if (headerIdx < 0) {
    throw new Error('未识别到支付宝账单表头（缺少交易时间/交易对方/商品说明/金额/交易订单号等列）');
  }

  const col = createColumnIndex(matrix[headerIdx]);

  const iTime = col('交易时间');
  const iCategory = col('交易分类');
  const iCounterparty = col('交易对方');
  const iGoods = col('商品说明');
  const iDir = col('收/支');
  const iAmount = col('金额');
  const iMethod = col('收/付款方式');
  const iStatus = col('交易状态');
  const iTxId = col('交易订单号');
  const iMerchantOrder = col('商家订单号');
  const iNote = col('备注');

  // Pre-scan all refund_success parent order IDs so closed orders that actually
  // settled & got refunded later are preserved as real outflow matching bank statements.
  const refundParentOrderIds = new Set<string>();
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.length < 7) continue;
    const status = String(row[iStatus] ?? '').trim();
    const txId = String(row[iTxId] ?? '').trim();
    if (status === '退款成功' && txId) {
      refundParentOrderIds.add(txId.split('_')[0]);
    }
  }

  const records: Omit<SourceRecord, 'batchId'>[] = [];
  let skippedCount = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.length < 7) continue;

    const rawTime = row[iTime];
    const parsedTime = normalizeDateTimeString(
      typeof rawTime === 'number' ? rawTime : String(rawTime ?? '').trim()
    );
    if (!parsedTime) continue;

    const platformCategory = iCategory >= 0 ? String(row[iCategory] ?? '').trim() : '';
    const counterparty = String(row[iCounterparty] ?? '').trim();
    const goods = String(row[iGoods] ?? '').trim();
    const rawDir = String(row[iDir] ?? '').trim();
    const amountCents = Math.abs(parseCents(row[iAmount] as string | number));
    const rawMethod = iMethod >= 0 ? String(row[iMethod] ?? '').trim() : '';
    const status = String(row[iStatus] ?? '').trim();
    const txId = String(row[iTxId] ?? '').trim();
    const merchantOrderId = iMerchantOrder >= 0 ? String(row[iMerchantOrder] ?? '').trim() : '';
    const note = iNote >= 0 ? String(row[iNote] ?? '').trim() : '';

    if (amountCents === 0) {
      skippedCount++;
      continue;
    }

    const { accountName, bankKey, promoNote } = extractBankAccount(rawMethod, 'alipay');

    let direction: Direction;
    let signedCents = amountCents;
    let linkedParentFingerprint: string | undefined;

    if (status === '退款成功' || platformCategory === '退款') {
      direction = 'refund';
      signedCents = amountCents;
      if (txId) {
        linkedParentFingerprint = `alipay:${txId.split('_')[0]}`;
      }
    } else if (rawDir === '支出') {
      if (status === '交易关闭') {
        if (txId && refundParentOrderIds.has(txId)) {
          // Closed after real payment & subsequent refund: keep as expense so it merges
          // cleanly with bank debit and offsets against the refund record.
          direction = 'expense';
          signedCents = -amountCents;
        } else {
          // Unpaid closed order: do not count in spending
          direction = 'transfer';
          signedCents = 0;
        }
      } else {
        direction = 'expense';
        signedCents = -amountCents;
      }
    } else if (rawDir === '收入') {
      direction = 'income';
      signedCents = amountCents;
    } else {
      direction = 'transfer';
      signedCents = 0;
    }

    const fingerprint = txId
      ? `alipay:${txId}`
      : `alipay_fallback:${parsedTime.datetime}:${signedCents}:${counterparty}:${r}`;

    const isFamilyCard = platformCategory === '亲友代付' || goods.includes('亲情卡');

    records.push({
      fingerprint,
      source: 'alipay',
      datetime: parsedTime.datetime,
      dateOnly: parsedTime.dateOnly,
      direction,
      amountCents,
      signedCents,
      accountName,
      bankKey,
      counterparty: counterparty || platformCategory || '支付宝商户',
      description: goods || (note && note !== '/' ? note : ''),
      platformCategory,
      txType: platformCategory,
      status,
      txId,
      merchantOrderId: merchantOrderId || undefined,
      linkedParentFingerprint,
      promoNote,
      isFamilyCard,
      rawSummary: `${platformCategory} | ${counterparty} | ${goods} | ${rawMethod} | ${status}`,
    });
  }

  return {
    source: 'alipay',
    records,
    skippedCount,
    warnings: [],
  };
}

export const alipayAdapter: TableStatementAdapter = {
  source: 'alipay',
  name: '支付宝',
  requiredHeaders: REQUIRED_HEADERS,
  matches: isAlipayMatrix,
  parseMatrix: parseAlipayMatrix,
};
